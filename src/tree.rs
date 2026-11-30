//! An agent CLI started so that ending it ends everything it started. On Windows the bun and
//! npm shims (`codex-acp.exe`, `.cmd` files) run the real agent as a child; killing only the
//! shim leaves that child alive and still holding the agent's session, so the next
//! `session/load` fails with "session in use". Dropping a `Tree` kills the whole tree.

use std::io;
use std::path::Path;
use std::process::{ExitStatus, Stdio};

use tokio::process::{Child, ChildStdin, ChildStdout, Command};

pub struct Tree {
    /// Windows only holds it for `kill_on_drop`; Unix reads its pid to signal the group.
    #[cfg_attr(windows, allow(dead_code))]
    child: Child,
    /// Closing the job kills every process in it, even if Facet itself dies without running
    /// destructors. Windows has no process groups to signal.
    #[cfg(windows)]
    _job: Option<job::Job>,
}

impl Tree {
    /// `argv` is the program followed by its arguments; `env` is added to the inherited
    /// environment. stderr is discarded: nothing reads it, and a full pipe would stall the agent.
    pub fn spawn(
        argv: &[String],
        env: &[(&str, String)],
    ) -> io::Result<(Self, ChildStdin, ChildStdout)> {
        Self::spawn_in(argv, env, None)
    }

    /// Like `spawn`, in folder `cwd`.
    pub fn spawn_in(
        argv: &[String],
        env: &[(&str, String)],
        cwd: Option<&Path>,
    ) -> io::Result<(Self, ChildStdin, ChildStdout)> {
        let mut cmd = Command::new(&argv[0]);
        if let Some(dir) = cwd {
            cmd.current_dir(dir);
        }
        cmd.args(&argv[1..])
            .envs(env.iter().map(|(k, v)| (k, v)))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        #[cfg(unix)]
        cmd.process_group(0);
        #[cfg(windows)]
        cmd.creation_flags(crate::claude::CREATE_NO_WINDOW);
        let mut child = cmd.spawn()?;
        #[cfg(windows)]
        let _job = job::Job::with(&child);
        let stdin = child.stdin.take().expect("stdin is piped");
        let stdout = child.stdout.take().expect("stdout is piped");
        Ok((
            Self {
                child,
                #[cfg(windows)]
                _job,
            },
            stdin,
            stdout,
        ))
    }

    /// For one-shot commands: waits for the process itself to end.
    pub async fn wait(&mut self) -> io::Result<ExitStatus> {
        self.child.wait().await
    }
}

#[cfg(unix)]
impl Drop for Tree {
    fn drop(&mut self) {
        if let Some(pid) = self
            .child
            .id()
            .and_then(|id| rustix::process::Pid::from_raw(id.cast_signed()))
        {
            let _ = rustix::process::kill_process_group(pid, rustix::process::Signal::KILL);
        }
    }
}

#[cfg(windows)]
mod job {
    use std::mem::size_of;
    use std::ptr::null;

    use tokio::process::Child;
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
        SetInformationJobObject,
    };

    pub struct Job(HANDLE);

    // A job handle is just a kernel object reference; any thread may use or close it.
    unsafe impl Send for Job {}

    impl Job {
        /// `None` if the job could not be set up: the child then still dies on drop
        /// (`kill_on_drop`), only its own children could survive.
        pub fn with(child: &Child) -> Option<Self> {
            // SAFETY: plain Win32 calls with valid arguments; the handle is closed in `Drop`
            // or right here on failure. The child has barely started, so it has not had
            // time to spawn processes that would escape the job.
            unsafe {
                let handle = CreateJobObjectW(null(), null());
                if handle.is_null() {
                    return None;
                }
                let job = Self(handle);
                let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
                info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                let set = SetInformationJobObject(
                    handle,
                    JobObjectExtendedLimitInformation,
                    (&raw const info).cast(),
                    size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                );
                let process = child.raw_handle()?;
                (set != 0 && AssignProcessToJobObject(handle, process as HANDLE) != 0)
                    .then_some(job)
            }
        }
    }

    impl Drop for Job {
        fn drop(&mut self) {
            // SAFETY: the handle is owned by this value and closed only here. Closing the
            // last handle of a KILL_ON_JOB_CLOSE job terminates its processes.
            unsafe { CloseHandle(self.0) };
        }
    }
}

#[cfg(all(test, windows))]
mod tests {
    use tokio::io::{AsyncBufReadExt, BufReader};

    use super::*;

    fn alive(pid: &str) -> bool {
        let out = std::process::Command::new("tasklist")
            .args(["/FI", &format!("PID eq {pid}"), "/NH"])
            .output()
            .expect("tasklist");
        String::from_utf8_lossy(&out.stdout).contains(pid)
    }

    /// The agent's own child (what a shim spawns) must die with the tree.
    #[test]
    fn drop_kills_grandchildren() {
        let script = "$p = Start-Process ping -ArgumentList '-n','60','127.0.0.1' -PassThru -WindowStyle Hidden; $p.Id; Start-Sleep 60";
        let argv: Vec<String> = ["powershell", "-NoProfile", "-Command", script]
            .map(Into::into)
            .into();
        tauri::async_runtime::block_on(async {
            let (tree, _stdin, stdout) = Tree::spawn(&argv, &[]).expect("spawn");
            let mut lines = BufReader::new(stdout).lines();
            let pid = lines.next_line().await.unwrap().expect("grandchild pid");
            let pid = pid.trim().to_owned();
            assert!(alive(&pid), "grandchild should be running");
            drop(tree);
            tokio::time::sleep(std::time::Duration::from_millis(500)).await;
            assert!(!alive(&pid), "grandchild survived the tree kill");
        });
    }
}
