// Stored history is not re-read while a session runs: ziran run session-reads.test.ts
import { emptyDetails } from "./sessions";
import { print } from "ziran";
import { createPracticeClient, setSessionRunning } from "./installed";

function expect(condition: boolean, message: string): void {
  if (!condition) {
    throw message;
  }
}

export function main(): void {
  let reads = 0;
  const selection = {
    owner: "owner",
    node: "node",
    localUser: undefined,
    current: () => true
  };
  const client = createPracticeClient(
    () => selection,
    (_contract, _version, envelope) => {
      let reply = '{"status":"ok"}';
      if (envelope.includes('"practice.v1.read"')) {
        reads++;
        reply = '{"status":"ok","data":{"revision":"1","targets":[],"days":[]}}';
      }
      return { poll: () => ({ state: "done", reply }) };
    }
  );
  client.frame(1);
  client.frame(2001);
  expect(reads === 2, "history is read every two seconds");

  setSessionRunning(true);
  client.frame(4001);
  client.frame(6001);
  expect(reads === 2, "a running session does not re-read history");

  client.discard("session");
  client.frame(8001);
  client.frame(8002);
  expect(reads === 3, "a write during a session is read back once");

  setSessionRunning(false);
  client.frame(20001);
  expect(reads === 4, "reading resumes after the session");
  let count = 0, revision: number | undefined = 1;
  let owner = "first";
  const watched = createPracticeClient(
    () => ({ ...selection, owner }),
    (_contract, _version, envelope) => {
      let reply = '{"status":"ok"}';
      if (envelope.includes('"practice.v1.read"')) {
        count++;
        reply = '{"status":"ok","data":{"revision":"1","targets":[],"days":[]},"achievementAlerts":false}';
        if (count === 2) revision = 3; // A concurrent write while reading.
      }
      return { poll: () => ({ state: "done", reply }) };
    },
    () => revision
  );
  watched.frame(1);
  watched.frame(2001);
  expect(count === 1, "unchanged watched history needs no transport");
  revision = 2;
  watched.frame(4001);
  watched.frame(6001);
  expect(count === 3, "including changes during a read");
  watched.discard("session");
  watched.frame(6002);
  watched.frame(6003);
  expect(count === 4, "read after write before watcher notification");
  owner = "second";
  watched.frame(6004);
  expect(count === 5, "account changes bypass an equal document counter");
  revision = undefined;
  watched.frame(9000);
  watched.frame(11000);
  expect(count === 7, "unknown change count always rechecks");
  let version = 1, alerts = false;
  const linked = createPracticeClient(
    () => selection,
    () => {
      const reply = JSON.stringify({
        status: "ok",
        data: { revision: String(version), targets: [], days: [] },
        achievementAlerts: alerts
      });
      return { poll: () => ({ state: "done", reply }) };
    }
  );
  expect(linked.frame(1, true), "initial selection must redraw");
  version++;
  expect(!linked.frame(2001, true), "awards alone do not redraw empty links");
  expect(linked.read().data?.revision === "2", "award revision stays current");
  version++;
  expect(linked.frame(4001), "normal consumers observe every revision");
  alerts = true;
  expect(linked.frame(6001, true), "alert changes remain visible");
  let ready = true, creates = 0, results = 0, snapshots = 0;
  let current = true, rejected = false, immediate = false;
  const local = createPracticeClient(
    () => current ? selection : undefined,
    (_contract, _version, envelope) => {
      let reply = '{"status":"pending"}';
      if (envelope.includes('"practice.v1.write"')) {
        creates++;
        if (immediate) reply = '{"status":"failed"}';
      } else if (envelope.includes('"practice.v1.write-result"')) {
        results++;
        reply = rejected ? '{"status":"conflict"}' : '{"status":"ok"}';
      } else {
        throw "embedded history crossed the installed app transport";
      }
      return { poll: () => ({ state: "done", reply }) };
    },
    () => 1,
    () => false,
    {
      ready: () => ready,
      read: () => {
        snapshots++;
        return {
          history: { status: "ok", data: { revision: String(snapshots), targets: [], days: [] } },
          preference: true
        };
      }
    }
  );
  local.frame(1);
  local.create("session", 6, 1700000000, [75], emptyDetails());
  expect(creates === 1 && local.writeStatus() === "unavailable", "start before paint, await receipt");
  expect(snapshots === 1 && results === 0, "no stale read before settlement");
  local.frame(3000);
  expect(creates === 1 && results === 1 && local.writeStatus() === "ok", "first ready frame reads receipt");
  expect(local.read().data?.revision === "2" && local.alertPreference() === true, "local readback");
  ready = false;
  local.create("next", 6, 1700000100, [75], emptyDetails());
  local.mood("next", 2);
  expect(creates === 1, "busy writer queues the session and mood");
  ready = true;
  rejected = true;
  local.frame(3002);
  local.frame(3003);
  local.frame(3004);
  expect(creates === 2 && local.writeStatus() === "conflict", "dependent mood needs success");
  immediate = true;
  local.create("failed", 6, 1700000180, [75], emptyDetails());
  expect(local.writeStatus() === "unavailable", "wait for the next client frame");
  local.frame(3005);
  expect(creates === 3 && results === 2 && local.writeStatus() === "failed", "keep immediate failure");
  immediate = false;
  local.create("old", 6, 1700000200, [75], emptyDetails());
  current = false;
  local.frame(3006);
  expect(creates === 4 && results === 2 && local.read().data === undefined, "drop old receipt on sign-out");
  for (const reply of ["", '{"status":"unavailable"}']) {
    const lost = createPracticeClient(() => selection, () => ({
      poll: () => ({ state: "done", reply })
    }));
    lost.create("lost", 2, 1700000200, [1], emptyDetails());
    lost.frame(1);
    expect(lost.writeStatus() === "failed", "no pending status after a terminal missing receipt");
  }
  let attempts = 0;
  const queued = createPracticeClient(() => selection, (_contract, _version, request) => {
    if (!request.includes('"practice.v1.write"')) return undefined;
    attempts++;
    if (attempts === 1) return undefined;
    return { poll: () => ({ state: "done", reply: '{"status":"ok"}' }) };
  });
  queued.create("one", 2, 1700000200, [1], emptyDetails());
  queued.mood("one", 4);
  queued.create("two", 2, 1700000300, [1], emptyDetails());
  queued.frame(1);
  queued.frame(2);
  expect(attempts === 2 && queued.writeStatus() === "ok", "preserve independent queued sessions");
  print("session reads: ok");
}
