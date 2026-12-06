import { expect, test } from "@playwright/test";
import { roomDuration, roomWaitDuration } from "../src/reception/room-duration";

const now = Date.parse("2026-10-23T10:00:00Z");
const first = {
  enteredAt: "2026-10-23T09:00:00Z",
  exitedAt: "2026-10-23T09:15:00Z",
};

test("a closed in-room visit uses closure for a missing exit and stays frozen", () => {
  const visit = {
    status: "in_room",
    lifecycle: "closed",
    closedAt: "2026-10-23T09:45:00Z",
    roomSessions: [
      first,
      { enteredAt: "2026-10-23T09:30:00Z", exitedAt: null },
    ],
  };
  expect(roomDuration(visit, now)).toBe("00:30:00");
  expect(roomDuration(visit, now + 86400000)).toBe("00:30:00");
  expect(roomDuration({ ...visit, closedAt: "invalid" }, now)).toBe("00:15:00");
  expect(
    roomDuration({ ...visit, closedAt: "2026-10-23T08:00:00Z" }, now),
  ).toBe("00:15:00");
  expect(roomDuration({ ...visit, status: "waiting" }, now)).toBe("00:15:00");
  expect(
    roomDuration(
      {
        ...visit,
        roomSessions: [{ ...first, exitedAt: "2026-10-23T09:10:00Z" }],
      },
      now,
    ),
  ).toBe("00:10:00");
});

test("waiting time ends at the first room entry regardless of re-entry or session order", () => {
  expect(
    roomWaitDuration("2026-10-23T08:45:00Z", [
      { enteredAt: "2026-10-23T09:30:00Z" },
      { enteredAt: "invalid" },
      { enteredAt: "2026-10-23T12:10:00+03:00" },
    ]),
  ).toBe("00:25:00");
});

test("waiting time preserves zero and durations longer than a day", () => {
  expect(roomWaitDuration("2026-10-23T09:00:00Z", [first])).toBe("00:00:00");
  expect(
    roomWaitDuration("2026-10-21T23:00:00Z", [
      { enteredAt: "2026-10-23T01:02:03Z" },
    ]),
  ).toBe("26:02:03");
});

test("waiting time omits missing, malformed and reversed timestamps", () => {
  expect(roomWaitDuration("2026-10-23T08:45:00Z", [])).toBe("—");
  expect(roomWaitDuration("invalid", [first])).toBe("—");
  expect(
    roomWaitDuration("2026-10-23T08:45:00Z", [{ enteredAt: "invalid" }]),
  ).toBe("—");
  expect(roomWaitDuration("2026-10-23T10:00:00Z", [first])).toBe("—");
});

test("room duration totals completed sessions without counting the time outside the room", () => {
  const visit = {
    status: "post_consultation",
    roomSessions: [
      first,
      {
        enteredAt: "2026-10-23T12:30:00+03:00",
        exitedAt: "2026-10-23T12:37:30+03:00",
      },
    ],
  };
  expect(roomDuration(visit, now)).toBe("00:22:30");
  expect(roomDuration(visit, now + 3600000)).toBe("00:22:30");
});

test("room duration includes the active session after re-entry", () => {
  const visit = {
    status: "in_room",
    roomSessions: [
      first,
      { enteredAt: "2026-10-23T09:30:00Z", exitedAt: null },
    ],
  };
  expect(roomDuration(visit, now)).toBe("00:45:00");
  expect(roomDuration(visit, now + 3000)).toBe("00:45:03");
});

test("room duration does not keep running for an exited or closed visit", () => {
  const roomSessions = [
    first,
    { enteredAt: "2026-10-23T09:30:00Z", exitedAt: null },
  ];
  expect(roomDuration({ status: "waiting", roomSessions }, now)).toBe(
    "00:15:00",
  );
  expect(
    roomDuration({ status: "in_room", lifecycle: "closed", roomSessions }, now),
  ).toBe("00:15:00");
});

test("room duration ignores missing, malformed and reversed timestamps instead of using arrival time", () => {
  expect(
    roomDuration({ status: "in_room", arrivedAt: "2026-10-23T08:00:00Z" }, now),
  ).toBe("—");
  expect(
    roomDuration(
      {
        status: "in_room",
        roomSessions: [
          { enteredAt: "invalid", exitedAt: null },
          { enteredAt: "2026-10-23T09:00:00Z", exitedAt: "invalid" },
          {
            enteredAt: "2026-10-23T09:00:00Z",
            exitedAt: "2026-10-23T08:00:00Z",
          },
        ],
      },
      now,
    ),
  ).toBe("—");
  expect(
    roomDuration(
      {
        status: "in_room",
        roomSessions: [{ enteredAt: "2026-10-23T11:00:00Z", exitedAt: null }],
      },
      now,
    ),
  ).toBe("00:00:00");
});

test("room duration totals milliseconds before rounding to seconds and preserves zero", () => {
  expect(
    roomDuration(
      {
        roomSessions: [
          {
            enteredAt: "2026-10-23T09:00:00.000Z",
            exitedAt: "2026-10-23T09:00:00.600Z",
          },
          {
            enteredAt: "2026-10-23T09:01:00.000Z",
            exitedAt: "2026-10-23T09:01:00.600Z",
          },
        ],
      },
      now,
    ),
  ).toBe("00:00:01");
  expect(
    roomDuration(
      {
        status: "in_room",
        roomSessions: [{ enteredAt: "2026-10-23T10:00:00Z", exitedAt: null }],
      },
      now,
    ),
  ).toBe("00:00:00");
});

test("room duration does not wrap at midnight or 24 hours", () => {
  expect(
    roomDuration(
      {
        roomSessions: [
          {
            enteredAt: "2026-10-21T23:00:00Z",
            exitedAt: "2026-10-23T01:02:03Z",
          },
        ],
      },
      now,
    ),
  ).toBe("26:02:03");
});
