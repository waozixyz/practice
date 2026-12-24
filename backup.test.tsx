import type { Exchange } from "waozi/entity/inbe-sync";
import { createSessionDocument, emptyDetails, readSession, replaceRounds, sessionCollection } from "./sessions";
// Export and import of everything Practice keeps, with made-up data only:
// ziran-compile build backup.test.tsx --target native, then run it with an empty HOME.
import { print } from "ziran";
import { workspace, fileLibrary } from "ziran/files/workspace";
import { documents } from "ziran/storage/documents";
import { create, open } from "ziran/zip/zip";
import { practiceAccount } from "./account";
import { createPracticeBackup, type BackupStep } from "./backup-jobs";
import { sessionTable } from "./backup";
import type { PracticeHost } from "./host";
import { personalTracks } from "./personal-music";
import { localPracticeScope } from "./legacy-service";
import { saveWorkout, savedWorkouts } from "./runners/workout_plans";
import type { PracticeRows } from "./runtime";
import {
  connectPracticeSettings,
  numberSetting,
  practiceSettingsScope,
  setNumberSetting,
  setTextSetting
} from "./settings";
import { selectedMusic } from "./music";
import { sha256 } from "ziran/crypto/sha256";

let user = "one";
let ended = false;
connectPracticeSettings({
  scope: () => ({ owner: "", node: "", localUser: user })
} as unknown as PracticeHost);

function check(what: string, value: boolean): void {
  if (!value) {
    throw new Error(what);
  }
}

const storage = documents("practice");
const folder = workspace("practice-backup-test");
const root = folder.root();

function rowsOf(name: string) {
  const account = practiceAccount(storage, localPracticeScope(name), true);
  const rows: PracticeRows = {
    current: () => user === name,
    read: account.backupRows,
    plan: account.planBackup,
    add: account.addBackup
  };
  return { account, rows, backup: createPracticeBackup(rows) };
}

const waiting: { done: () => boolean; left: number; go: () => void }[] = [];
const wait = (done: () => boolean) =>
  new Promise<void>((resolve) => {
    waiting.push({ done, left: 2000, go: resolve });
  });

function frame(): boolean {
  const now = waiting[0];
  if (now !== undefined && now.done()) {
    waiting.shift();
    now.go();
  } else if (now !== undefined && --now.left === 0) {
    throw new Error("timeout");
  }
  return !ended;
}

async function finish(step: BackupStep, settle: () => unknown): Promise<string> {
  let state = step();
  await wait(() => {
    settle();
    state = state === "working" ? step() : state;
    return state !== "working";
  });
  settle();
  return state;
}

async function pack(name: string, file: string, music: boolean) {
  user = name;
  const { backup, account } = rowsOf(name);
  const zip = create(root, file, { maxBytes: 500000000 });
  check(
    "export " + file,
    (await finish(backup.write(zip, "practice/", music), account.settle)) === "done"
  );
  zip.close();
  return open(root, file, { maxBytes: 500000000 });
}

const texts = ["sessions.json", "awards.json", "settings.json", "sessions.csv"];

async function lateUpload() {
  const account = practiceAccount(storage, localPracticeScope("sync"));
  const id = "late", start = 1700000000;
  const document = createSessionDocument({ id, activity: 0, local_date: 20231114,
    started_at: start, mood: 1, rounds: [10], details: emptyDetails() });
  const row = { collection: sessionCollection, id, document, updated_at: start * 1000, deleted_at: 0 };
  function begin(): Exchange {
    const exchange = account.store.startSync().exchange;
    if (!exchange) throw new Error("sync start");
    return exchange;
  }
  async function finishSync(exchange: Exchange, version: number, record: typeof row) {
    check("stage", exchange.stage("", { version, cursor: "", records: [record] }) === "ok");
    await wait(() => exchange.finish() !== "pending");
    check("finish", exchange.finish() === "ok");
  }
  await finishSync(begin(), 1, row);
  account.mood(id, 3);
  await wait(() => account.settle() !== "held");
  const late = begin();
  check("sent", late.request().writes.some((w) => w.id === id));
  account.mood(id, 5);
  await wait(() => account.settle() !== "held");
  await finishSync(late, 2, { ...row, updated_at: row.updated_at + 1000,
    document: replaceRounds(id, document, [77], start + 1) ?? "" });
  const next = begin();
  const repair = next.request().writes.find((w) => w.id === id);
  const session = readSession(id, repair?.document ?? "");
  check("late mood", session?.mood === 5 && session.rounds[0] === 77);
  const stamp = (repair?.updated_at ?? 0) + 10000;
  await finishSync(next, 3, { ...row, updated_at: stamp, deleted_at: Math.floor(stamp / 1000), document: "" });
  check("edit beats delete", account.store.uploads(20).writes.some((w) =>
    w.id === id && w.updated_at > stamp && readSession(id, w.document)?.mood === 5));
  print("Late upload OK");
}

async function main() {
  await wait(() => storage.ready());
  await lateUpload();
  const one = rowsOf("one");
  const start = 1700000000;
  const details = {
    version: 1,
    duration_seconds: 0,
    repetitions: 0,
    start_seconds: 0,
    end_seconds: 0,
    cycles: 0,
    item: "",
    title: ""
  };
  for (let i = 0; i < 40; i++) {
    const activity = i % 7;
    const receipt = one.account.create(
      "s" + i,
      activity,
      start + i * 86400,
      activity === 0 ? [60, 75, 90] : [],
      { ...details, duration_seconds: activity === 0 ? 0 : 600 + i },
      0
    );
    check("session " + i + " " + receipt.status, receipt.status !== "invalid");
    await wait(() => one.account.settle() !== "held");
  }
  setNumberSetting("whm_rounds", 5, 1, 10);
  setTextSetting("voice_taichi", "male");
  check(
    "workout",
    saveWorkout({
      scope: practiceSettingsScope() ?? "",
      slot: -1,
      original: "",
      plan: {
        name: 'Morgen, "früh"',
        nodes: [
          { kind: "exercise", depth: 0, exercise: 0, seconds: 30, variant: 0, rest: 10 }
        ]
      }
    }) === "saved"
  );
  // A track in slot 5, chosen for meditation.
  const library = fileLibrary("practice-music");
  const track = library.create(sha256(practiceSettingsScope() ?? "") + "-5", 1000000);
  for (let i = 0; i < 4; i++) {
    track.write(Array.from({ length: 50000 }, (_, at) => (at * 7 + i) & 255));
  }
  track.finish();
  setTextSetting("local_track_5", "My: song/1.mp3");
  setTextSetting("practice_music_mask", "2");
  setTextSetting("practice_music_track_meditation", "5");

  const count = one.backup.count();
  check(
    "count " + JSON.stringify(count),
    count.sessions === 40 &&
      count.workouts === 1 &&
      count.tracks === 1 &&
      count.trackBytes === 200000
  );
  const first = await pack("one", "one.zip", true);
  check(
    "files " + JSON.stringify(first.entries().map((entry) => entry.name)),
    first.entries().some((entry) => entry.name === "practice/music/05 My_ song_1.mp3")
  );
  check("awards", first.readText("practice/awards.json").split('"earned"').length > 5);
  const csv = first.readText("practice/sessions.csv").split("\n");
  check("csv " + csv[1], csv.length === 42 && csv[1].endsWith(",3,225,0"));
  print(csv.slice(0, 3).join("\n"));

  // The same file here changes nothing.
  const same = one.backup.read(first, "practice/");
  check("read", same !== undefined);
  if (same === undefined) {
    return;
  }
  const plan = one.backup.plan(same);
  check(
    "plan here " + JSON.stringify(plan),
    plan?.added === 0 && plan.updated === 0 && plan.deleted === 0
  );

  // An empty profile gets everything, and exports the same again.
  user = "two";
  const two = rowsOf("two");
  check("empty", two.backup.count().sessions === 0);
  const job = two.backup.add(same, {
    restore: false,
    music: { archive: first, folder: "practice/" }
  });
  check("import", (await finish(job.step, two.account.settle)) === "done");
  check(
    "added " + JSON.stringify(job.added),
    job.added.sessions === 40 &&
      job.added.workouts === 1 &&
      job.added.tracks === 1 &&
      job.added.skipped === 0
  );
  check(
    "settings",
    numberSetting("whm_rounds", 3, 1, 10) === 5 && savedWorkouts().length === 1
  );
  check("track", personalTracks()[0].slot === 3 && selectedMusic("meditation") === 3);
  const second = await pack("two", "two.zip", true);
  for (const name of texts) {
    const here = second.readText("practice/" + name, 10000000);
    const from = first.readText("practice/" + name, 10000000);
    check(
      name + " differs",
      name === "settings.json"
        ? here.replace('meditation": "3"', 'meditation": "5"') === from
        : here === from
    );
  }

  // Twice the same file.
  const again = two.backup.add(same, {
    restore: true,
    music: { archive: first, folder: "practice/" }
  });
  check("again", (await finish(again.step, two.account.settle)) === "done");
  check(
    "nothing new " + JSON.stringify(again.added),
    again.added.sessions === 0 && again.added.workouts === 0 && again.added.tracks === 0
  );

  // Deleted here since: stays away, and comes back only when asked for.
  two.account.discard("s3");
  await wait(() => two.account.settle() !== "held");
  check("deleted", two.backup.plan(same)?.deleted === 1);
  const quiet = two.backup.add(same, { restore: false });
  check("quiet", (await finish(quiet.step, two.account.settle)) === "done");
  check(
    "still deleted",
    two.backup.count().sessions === 39 && quiet.added.sessions === 0
  );
  const back = two.backup.add(same, { restore: true });
  check("back", (await finish(back.step, two.account.settle)) === "done");
  check("came back", two.backup.count().sessions === 40 && back.added.sessions === 1);

  // Another account in the middle gets nothing, and no track stays behind.
  user = "three";
  const three = rowsOf("three");
  const stopped = three.backup.add(same, {
    restore: false,
    music: { archive: first, folder: "practice/" }
  });
  check("placed", stopped.step() === "working");
  const files = library.list().length;
  user = "four";
  check("switched", stopped.step() === "failed" && library.list().length === files - 1);
  const four = rowsOf("four");
  check(
    "four is empty",
    four.backup.count().sessions === 0 && personalTracks().length === 0
  );
  user = "three";
  check(
    "three is empty",
    three.backup.count().sessions === 0 && personalTracks().length === 0
  );

  // Given up, nothing stays. A file left by a killed import is no obstacle either.
  const music = { archive: first, folder: "practice/" };
  const given = three.backup.add(same, { restore: false, music });
  check("placed again", given.step() === "working");
  given.stop();
  check("stopped", given.step() === "failed" && library.list().length === files - 1);
  const left = library.create(sha256(practiceSettingsScope() ?? "") + "-3", 100);
  left.write([1, 2, 3]);
  left.finish();
  const over = three.backup.add(same, { restore: false, music });
  check("over it", (await finish(over.step, three.account.settle)) === "done");
  check(
    "its track",
    over.added.tracks === 1 && library.list().some((file) => file.size === 200000)
  );

  // Ten sessions a week over six years, in one go.
  user = "many";
  const many = rowsOf("many");
  const rows = same.rows.filter((row) => row.id.startsWith("s"));
  const lots = Array.from({ length: 3000 }, (_, i) => {
    const row = rows[i % rows.length];
    return {
      ...row,
      id: "m" + i,
      document: row.document.replace('"id":"' + row.id + '"', '"id":"m' + i + '"')
    };
  });
  const began = Date.now();
  const large = many.backup.add(
    { ...same, rows: lots, music: [], workouts: [] },
    { restore: false }
  );
  check("large", (await finish(large.step, many.account.settle)) === "done");
  const stored = Date.now();
  await pack("many", "many.zip", false);
  print(
    "3000 sessions: in " +
      (stored - began) +
      " ms, out " +
      (Date.now() - stored) +
      " ms"
  );
  check("all there", many.backup.count().sessions === 3000);

  // Damaged files are refused.
  for (const [name, text] of [
    [
      "sessions.json",
      '{"version":1,"sessions":[{"id":"s1","updated_at":1,"session":{}}]}'
    ],
    ["sessions.json", "{"],
    ["awards.json", '{"version":2,"awards":[]}'],
    ["settings.json", '{"version":1,"workouts":[{"plan":5}]}'],
    [
      "music.json",
      '{"version":1,"tracks":[{"slot":3,"title":"x","file":"music/x","size":3}]}'
    ]
  ]) {
    const zip = create(root, "bad.zip");
    zip.writestr("practice/" + name, text);
    zip.close();
    check(
      "damaged " + name,
      three.backup.read(open(root, "bad.zip"), "practice/") === undefined
    );
  }
  check(
    "formula",
    sessionTable([
      {
        ...(one.account.backupRows() ?? [])[0],
        document: (one.account.backupRows() ?? [])[0].document.replace(
          /^\{/,
          '{"source":"=1+1",'
        )
      }
    ])[1][2] === "'=1+1"
  );
  print("Practice backup OK");
}

main().then(
  () => (ended = true),
  (error: unknown) => {
    ended = true;
    print("FAIL " + (error instanceof Error ? error.message : String(error)));
  }
);

export default (
  <window title="Practice backup" w={300} h={200}>
    <main onFrame={frame}>Practice backup</main>
  </window>
);
