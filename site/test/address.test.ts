import { expect, test } from "bun:test";
import { address } from "../src/address";

test.each([
  ["pockon.example.com", "https://pockon.example.com"],
  [" https://Pockon.Example.com/gadgets?x=1 ", "https://pockon.example.com"],
  ["192.168.0.10:8080", "http://192.168.0.10:8080"],
  ["http://192.168.0.10:8080/", "http://192.168.0.10:8080"],
  ["https://10.0.0.2", "https://10.0.0.2"],
  ["http://casa.local:8080", "http://casa.local:8080"],
])("%s is %s", (typed, url) => {
  expect(address(typed)).toMatchObject({ ok: true, url });
});

test.each([
  ["", "empty"],
  ["pockon", "address"],
  ["my dashboard.com:abc", "address"],
  ["http://pockon.example.com", "https"],
  ["http://172.32.0.1", "https"],
])("%s is refused: %s", (typed, why) => {
  expect(address(typed)).toEqual({ ok: false, why: why as "empty" });
});
