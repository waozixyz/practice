// Stored history is not re-read while a session runs: ziran run session-reads.test.ts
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
  print("session reads: ok");
}
