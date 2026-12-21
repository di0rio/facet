import { expect, test } from "bun:test";
import { readSchedule } from "./when";

const slot = (s: string) => {
  const r = readSchedule(s).slot;
  return r && `${r.every} ${r.hour}:${String(r.minute ?? 0).padStart(2, "0")}`;
};

test("reads the schedule written in the instructions", () => {
  expect(slot("todo dia às 9h, resuma as notícias")).toBe("daily 9:00");
  expect(slot("Todos os dias as 18:30 veja o CI")).toBe("daily 18:30");
  expect(slot("todo dia às 8 da noite me lembra")).toBe("daily 20:00");
  expect(slot("todo dia útil às 7h45 confira")).toBe("weekdays 7:45");
  expect(slot("de segunda a sexta ao meio-dia, avise")).toBe("weekdays 12:00");
  expect(slot("veja os erros a cada hora")).toBe("hourly 9:00");
  expect(slot("every weekday at 6pm check the build")).toBe("weekdays 18:00");
  expect(slot("At 9, every day, say hi")).toBe("daily 9:00");
  expect(slot("every day at midnight clean up")).toBe("daily 0:00");
  expect(slot("todo dia me manda as notícias às 18h")).toBe("daily 18:00");
});

test("numbers and times that are not a schedule", () => {
  expect(slot("resuma as 3 notícias de hoje")).toBeNull();
  expect(slot("o que mudou desde as 9h?")).toBeNull();
  expect(slot("todo dia as 3 notícias principais")).toBe("daily 9:00");
  expect(slot("todo dia às 99h")).toBeNull();
  expect(slot("O que fazer em dias úteis?")).toBeNull();
  expect(slot("Se hoje for dia útil, avise")).toBeNull();
  expect(slot("Daily scrum notes from the last commits")).toBeNull();
  expect(slot("explain what hourly means")).toBeNull();
  expect(slot("check every day at 9am and 6pm")).toBeNull();
  expect(slot("todo dia às 9h e às 18h, veja o CI")).toBeNull();
  expect(slot("every hour at 9:30, ping")).toBeNull();
  expect(slot("todo dia às 9h, resuma o que mudou desde as 18h")).toBe("daily 9:00");
  expect(slot("compare o que muda todo dia no preço")).toBeNull();
});

test("the agent gets the task without the schedule", () => {
  expect(readSchedule("todo dia às 9h, resuma as notícias").task).toBe("resuma as notícias");
  expect(readSchedule("check the build every weekday at 6pm").task).toBe("check the build");
  expect(readSchedule("todo dia as 3 notícias principais").task).toBe("as 3 notícias principais");
  expect(readSchedule("todo dia às 9h").task).toBe("todo dia às 9h");
  expect(readSchedule("todo dia às 9h30min, veja o CI").task).toBe("veja o CI");
  expect(readSchedule("me manda todo dia às 9h as notícias").task).toBe("me manda as notícias");
  expect(readSchedule("me manda todo dia as notícias às 18h")).toEqual({
    slot: { every: "daily", hour: 18, minute: 0 },
    task: "me manda todo dia as notícias às 18h",
  });
});
