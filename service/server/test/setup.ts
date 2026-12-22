// Tests run against a real Postgres, in a database of their own that is made again from nothing on every run.
// TEST_DATABASE_URL picks the server (the database's name in it is replaced); the default is the local one.
import { SQL } from "bun";

const base = new URL(process.env.TEST_DATABASE_URL ?? "postgres://postgres:proto@127.0.0.1:55432/postgres");
// TEST_SHARD lets test files run side by side, each on its own database.
const name = `pockon_test${(process.env.TEST_SHARD ?? "").replace(/\W/g, "")}`;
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
