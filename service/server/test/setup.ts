// Tests run against a real Postgres. `bun run test` runs the files side by side and apart (--parallel, which isolates each
// one): each worker has a database, and this file makes it again from nothing before every test file, so none finds what
// another left.
// TEST_DATABASE_URL picks the server (the database's name in it is replaced); the default is the local one.
import { SQL } from "bun";

const base = new URL(process.env.TEST_DATABASE_URL ?? "postgres://postgres:proto@127.0.0.1:55432/postgres");
// TEST_SHARD lets whole runs go at the same time too.
const name = `pockon_test${(process.env.TEST_SHARD ?? "").replace(/\W/g, "")}_${process.env.BUN_TEST_WORKER_ID ?? process.env.JEST_WORKER_ID ?? 0}`;
const admin = new SQL({ url: base.toString() });
await admin.unsafe(`drop database if exists ${name} with (force)`);
await admin.unsafe(`create database ${name}`);
await admin.close();

base.pathname = `/${name}`;
process.env.DATABASE_URL = base.toString();
process.env.PUBLIC_URL = "http://localhost:3000";
process.env.NODE_ENV = "test";
process.env.SETUP_CODE = "codigo-de-teste";
// Releases come from a fake GitHub the tests control (test/fake-github.ts).
const { fakeGithub } = await import("./fake-github");
process.env.GITHUB_API = `http://127.0.0.1:${fakeGithub.port}`;
process.env.RELEASES_API = `http://127.0.0.1:${fakeGithub.port}`;
