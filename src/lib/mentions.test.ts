import assert from "node:assert/strict";
import test from "node:test";

import {
  applyMention,
  filterMentionCandidates,
  findMentionQuery,
  findSlashQuery,
  insertHandles,
  splitMentions,
} from "./mentions.ts";

test("a lone @ at the start of the text is a mention query", () => {
  const mention = findMentionQuery("@", 1);

  assert.deepEqual(mention, { start: 0, query: "" });
});

test("a typed handle after @ is the query", () => {
  const mention = findMentionQuery("@Ch", 3);

  assert.deepEqual(mention, { start: 0, query: "Ch" });
});

test("a mention in the middle of the text is found", () => {
  const mention = findMentionQuery("olá @Ch mundo", 7);

  assert.deepEqual(mention, { start: 4, query: "Ch" });
});

test("an e-mail address is not a mention", () => {
  assert.equal(findMentionQuery("a@b", 3), null);
  assert.equal(findMentionQuery("someone@example.com", 18), null);
});

test("an @ after a space starts a mention", () => {
  const mention = findMentionQuery("olá @Ch", 7);

  assert.equal(mention?.start, 4);
});

test("an @ after a line break starts a mention", () => {
  const mention = findMentionQuery("linha\n@Ch", 9);

  assert.deepEqual(mention, { start: 6, query: "Ch" });
});

test("a caret in the middle of a handle returns the partial query", () => {
  const mention = findMentionQuery("@Ch", 2);

  assert.deepEqual(mention, { start: 0, query: "C" });
});

test("a caret outside the text returns null", () => {
  assert.equal(findMentionQuery("@Ch", -1), null);
  assert.equal(findMentionQuery("@Ch", 4), null);
  assert.equal(findMentionQuery("", 1), null);
  assert.equal(findMentionQuery("", -1), null);
});

test("a caret past the end does not find a mention further back", () => {
  assert.equal(findMentionQuery("@Ch", 99), null);
  assert.equal(findMentionQuery("texto @Ch", 99), null);
  assert.equal(findMentionQuery("@Ch texto", 99), null);
});

test("a negative caret does not find a mention", () => {
  assert.equal(findMentionQuery("@Ch", -5), null);
  assert.equal(findMentionQuery("texto @Ch", -5), null);
});

test("a mention without a body is found at the caret", () => {
  const mention = findMentionQuery("olá @", 5);

  assert.deepEqual(mention, { start: 4, query: "" });
});

test("an @ glued to a word does not start a mention", () => {
  assert.equal(findMentionQuery("email@", 6), null);
  assert.equal(findMentionQuery("email@dom", 9), null);
});

test("text without an @ is not a mention", () => {
  assert.equal(findMentionQuery("Ch", 2), null);
  assert.equal(findMentionQuery("olá mundo", 9), null);
});

test("applyMention inserts the handle at the start of the text", () => {
  const result = applyMention("@Ch", { start: 0, query: "Ch" }, 3, "Rick01");

  assert.equal(result.text, "@Rick01 ");
  assert.equal(result.caret, 8);
});

test("applyMention inserts the handle in the middle of the text", () => {
  const result = applyMention(
    "olá @Ch mundo",
    { start: 4, query: "Ch" },
    7,
    "Rick01",
  );

  assert.equal(result.text, "olá @Rick01  mundo");
  assert.equal(result.caret, 12);
});

test("applyMention inserts the handle at the end of the text", () => {
  const result = applyMention("olá @", { start: 4, query: "" }, 5, "Rick01");

  assert.equal(result.text, "olá @Rick01 ");
  assert.equal(result.caret, 12);
});

test("applyMention keeps the text before and after the mention", () => {
  const result = applyMention(
    "antes @Ch depois",
    { start: 6, query: "Ch" },
    9,
    "X",
  );

  assert.equal(result.text, "antes @X  depois");
  assert.equal(result.caret, 9);
});

test("filterMentionCandidates matches by handle prefix", () => {
  const elements = [
    { handle: "Rick01", name: "Rick" },
    { handle: "Carla", name: "Carla" },
    { handle: "Rick02", name: "Outro" },
  ];

  const result = filterMentionCandidates(elements, "ric");

  assert.deepEqual(
    result.map((e) => e.handle),
    ["Rick01", "Rick02"],
  );
});

test("filterMentionCandidates matches by name when the handle does not start with the query", () => {
  const elements = [
    { handle: "Rick01", name: "Rick" },
    { handle: "Carla", name: "Carla Rodrigues" },
  ];

  const result = filterMentionCandidates(elements, "rodrig");

  assert.deepEqual(
    result.map((e) => e.handle),
    ["Carla"],
  );
});

test("filterMentionCandidates puts handle matches before name matches", () => {
  const elements = [
    { handle: "Zeta", name: "Rick" },
    { handle: "Rick01", name: "Zeta" },
  ];

  const result = filterMentionCandidates(elements, "ric");

  assert.deepEqual(
    result.map((e) => e.handle),
    ["Rick01", "Zeta"],
  );
});

test("filterMentionCandidates ignores elements without a handle", () => {
  const elements = [
    { handle: undefined, name: "Sem handle" },
    { handle: "Rick01", name: "Rick" },
  ];

  const result = filterMentionCandidates(elements, "");

  assert.deepEqual(
    result.map((e) => e.handle),
    ["Rick01"],
  );
});

test("filterMentionCandidates with an empty query returns the first elements with a handle", () => {
  const elements = [
    { handle: undefined, name: "Sem handle" },
    { handle: "A", name: "A" },
    { handle: "B", name: "B" },
    { handle: "C", name: "C" },
  ];

  const result = filterMentionCandidates(elements, "");

  assert.deepEqual(
    result.map((e) => e.handle),
    ["A", "B", "C"],
  );
});

test("filterMentionCandidates respects the limit", () => {
  const elements = [
    { handle: "A", name: "A" },
    { handle: "B", name: "B" },
    { handle: "C", name: "C" },
    { handle: "D", name: "D" },
  ];

  assert.equal(filterMentionCandidates(elements, "").length, 4);
  assert.equal(filterMentionCandidates(elements, "", 2).length, 2);
  assert.deepEqual(
    filterMentionCandidates(elements, "", 2).map((e) => e.handle),
    ["A", "B"],
  );
});

test("filterMentionCandidates caps at six by default", () => {
  const elements = Array.from({ length: 10 }, (_, index) => ({
    handle: `H${index}`,
    name: `Elemento ${index}`,
  }));

  const result = filterMentionCandidates(elements, "");

  assert.equal(result.length, 6);
  assert.deepEqual(
    result.map((e) => e.handle),
    ["H0", "H1", "H2", "H3", "H4", "H5"],
  );
});

test("filterMentionCandidates does not repeat an element in both groups", () => {
  const elements = [{ handle: "Rick", name: "Rick" }];

  const result = filterMentionCandidates(elements, "ric");

  assert.equal(result.length, 1);
});

test("applyMention: choosing a suggestion with the caret inside a handle replaces the whole word", () => {
  const mention = findMentionQuery("@Chris walks", 4);
  assert.ok(mention);
  assert.deepEqual(applyMention("@Chris walks", mention, 4, "Chris"), {
    text: "@Chris  walks",
    caret: 7,
  });
});

import { addHandles, applySlash, removeHandle } from "./mentions.ts";

test("addHandles appends only handles the prompt lacks", () => {
  assert.equal(addHandles("", ["A", "B"]), "@A @B ");
  assert.equal(addHandles("hi", ["A"]), "hi @A ");
  assert.equal(addHandles("hi @A there", ["A", "B"]), "hi @A there @B ");
  assert.equal(addHandles("x @Ab", ["A"]), "x @Ab @A ");
});

test("removeHandle drops the handle and one trailing space", () => {
  assert.equal(removeHandle("hi @A there", "A"), "hi there");
  assert.equal(removeHandle("@A @B ", "A"), "@B ");
  assert.equal(removeHandle("x @Ab y", "A"), "x @Ab y");
  assert.equal(removeHandle("mail a@A.com", "A"), "mail a@A.com");
});

test("a lone / at the start of the text is a slash query", () => {
  assert.deepEqual(findSlashQuery("/", 1), { start: 0, query: "" });
});

test("a typed name after / is the slash query", () => {
  assert.deepEqual(findSlashQuery("/Ret", 4), { start: 0, query: "Ret" });
});

test("a slash in the middle of the text is found", () => {
  assert.deepEqual(findSlashQuery("olá /Ret mundo", 8), { start: 4, query: "Ret" });
});

test("a slash after a space or a line break starts a query", () => {
  assert.equal(findSlashQuery("olá /Ret", 8)?.start, 4);
  assert.deepEqual(findSlashQuery("linha\n/Ret", 10), { start: 6, query: "Ret" });
});

test("a slash query has the same caret and word-boundary rules as a mention", () => {
  assert.deepEqual(findSlashQuery("/Ret", 2), { start: 0, query: "R" });
  assert.equal(findSlashQuery("email/Ret", 9), null);
  assert.deepEqual(findSlashQuery("olá /", 5), { start: 4, query: "" });
  assert.equal(findSlashQuery("/Ret", -1), null);
  assert.equal(findSlashQuery("/Ret", 99), null);
  assert.equal(findSlashQuery("Ret", 3), null);
  assert.equal(findSlashQuery("olá @Ret", 8), null);
});

test("um / dentro de uma URL não abre o menu de skills", () => {
  // `https://` e o caminho: nenhum dos dois é um gatilho de skill.
  assert.equal(findSlashQuery("veja https://", 13), null);
  assert.equal(findSlashQuery("veja https://exemplo", 18), null);
  assert.equal(findSlashQuery("veja https://exemplo.com/a", 23), null);
  assert.equal(findSlashQuery("dia/noite", 8), null);
});

test("um / depois de dois-pontos não abre o menu de skills", () => {
  assert.equal(findSlashQuery("nota:/", 6), null);
});

test("um / solto no texto continua abrindo o menu de skills", () => {
  assert.deepEqual(findSlashQuery("texto /ret", 10), { start: 6, query: "ret" });
  assert.deepEqual(findSlashQuery("texto /", 7), { start: 6, query: "" });
});

test("a rejeição de URL não muda o @mention", () => {
  assert.deepEqual(findMentionQuery("@Ana", 4), { start: 0, query: "Ana" });
  assert.deepEqual(findMentionQuery("a@b.com", 7), null);
});

test("applySlash removes the whole /token being typed", () => {
  assert.deepEqual(applySlash("/Ret", { start: 0, query: "Ret" }, 4), {
    text: "",
    caret: 0,
  });
  assert.deepEqual(applySlash("olá /Ret mundo", { start: 4, query: "Ret" }, 8), {
    text: "olá  mundo",
    caret: 4,
  });
  assert.deepEqual(applySlash("olá / mundo", { start: 4, query: "" }, 5), {
    text: "olá  mundo",
    caret: 4,
  });
});

test("splitMentions: marks only known handles, anywhere in the text", () => {
  const known = (handle: string) => handle === "Jesus01";
  assert.deepEqual(splitMentions("a @Jesus01 b @nobody x@Jesus01", known), [
    { text: "a ", mention: false },
    { text: "@Jesus01", mention: true },
    { text: " b @nobody x@Jesus01", mention: false },
  ]);
});

test("insertHandles: writes at the caret without splitting a word", () => {
  assert.deepEqual(insertHandles("uma cena linda", ["a"], 5), { text: "uma cena @a linda", caret: 12 });
  assert.deepEqual(insertHandles("uma cena", ["a"], 4), { text: "uma @a cena", caret: 7 });
  assert.deepEqual(insertHandles("uma cena", ["a"], 8), { text: "uma cena @a ", caret: 12 });
  assert.deepEqual(insertHandles("@a cena", ["a"], 7), { text: "@a cena", caret: 7 });
});
