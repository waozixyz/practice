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
  print("session reads: ok");
}
