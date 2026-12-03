// the dependency graph groups crowded colours, and each colour opens and closes on its own
import assert from "node:assert/strict";
import test from "node:test";

import { GROUP_AFTER, buildGraphModel, groupableKinds, nodeKindKey } from "../graph.mjs";

const many = (count, node_type, prefix) =>
  Array.from({ length: count }, (_, index) => ({ key: `${prefix}${index}`, node_type, node_id: `${prefix}_${index}`, node_version: "V1" }));

// three crowded colours (6 nodes each) and two small ones (3 and 1 nodes)
const genotype = many(6, "genotype_evidence", "g");
const purple = [
  ...many(2, "case_rule_version", "pa"),
  ...many(2, "panel_id", "pb"),
  ...many(2, "mapping_version", "pc"),
];
const cyan = [
  ...many(3, "evaluator_version", "ta"),
  ...many(3, "amrfinder_db", "tb"),
];
const ast = many(3, "ast_evidence", "a");
const subgraph = {
  nodes: [
    { key: "c", node_type: "case", node_id: "CASE_1", node_version: null },
    ...genotype,
    ...ast,
    { key: "r", node_type: "interpretation_rule", node_id: "RULE_1", node_version: "V1" },
    ...purple,
    ...cyan,
  ],
  edges: [
    ...genotype.map((node) => ({ source: "c", target: node.key, dep_type: "input", edge_type: "evidence" })),
    ...purple.slice(0, 4).map((node) => ({ source: "c", target: node.key, dep_type: "input", edge_type: "version" })),
    { source: "c", target: "r", dep_type: "support", edge_type: "rule" },
  ],
};
const total = subgraph.nodes.length;

test("a colour is grouped only above the limit", () => {
  assert.equal(GROUP_AFTER, 5);
});

test("version types share the two version colours", () => {
  assert.equal(nodeKindKey("case_rule_version"), "rule_version");
  assert.equal(nodeKindKey("panel_id"), "rule_version");
  assert.equal(nodeKindKey("evaluator_version"), "tool_version");
  assert.equal(nodeKindKey("genotype_evidence"), "genotype_evidence");
});

test("only crowded colours can be grouped, in drawing order", () => {
  assert.deepEqual(
    groupableKinds(subgraph).map((item) => [item.key, item.count]),
    [["genotype_evidence", 6], ["rule_version", 6], ["tool_version", 6]],
  );
});

test("a crowded colour shows as one box with its node count, small colours stay open", () => {
  const model = buildGraphModel(subgraph);
  const groups = model.nodes.filter((node) => node.group);
  assert.deepEqual(groups.map((node) => [node.kindKey, node.label, node.subtitle]), [
    ["genotype_evidence", "6 nodes", "select to open"],
    ["rule_version", "6 nodes", "select to open"],
    ["tool_version", "6 nodes", "select to open"],
  ]);
  // case + 3 ast + rule stay as single nodes, plus the three groups
  assert.equal(model.nodes.length, 5 + 3);
  assert.equal(model.nodes.filter((node) => node.node_type === "ast_evidence").length, 3);
});

test("exactly five nodes of one colour are not grouped, six are", () => {
  const five = { nodes: many(5, "genotype_evidence", "x"), edges: [] };
  const six = { nodes: many(6, "genotype_evidence", "x"), edges: [] };
  assert.equal(buildGraphModel(five).nodes.some((node) => node.group), false);
  assert.deepEqual(groupableKinds(five), []);
  assert.equal(buildGraphModel(six).nodes.filter((node) => node.group).length, 1);
});

test("links to a group count once, with how many there were", () => {
  const model = buildGraphModel(subgraph);
  const toGroup = model.edges.filter((edge) => edge.target === "group:genotype_evidence");
  assert.equal(toGroup.length, 1);
  assert.equal(toGroup[0].count, 6);
  const toVersions = model.edges.filter((edge) => edge.target === "group:rule_version");
  assert.equal(toVersions.length, 1);
  assert.equal(toVersions[0].count, 4);
});

test("opening one colour leaves the other groups closed", () => {
  const model = buildGraphModel(subgraph, new Set(["rule_version"]));
  assert.equal(model.nodes.filter((node) => nodeKindKey(node.node_type) === "rule_version").length, 6);
  assert.deepEqual(model.nodes.filter((node) => node.group).map((node) => node.kindKey), ["genotype_evidence", "tool_version"]);
  assert.deepEqual(model.headers.map((header) => [header.kindKey, header.count]), [["rule_version", 6]]);
});

test("opening every colour shows every node and a header for each", () => {
  const model = buildGraphModel(subgraph, new Set(["genotype_evidence", "rule_version", "tool_version"]));
  assert.equal(model.nodes.length, total);
  assert.equal(model.nodes.some((node) => node.group), false);
  assert.deepEqual(model.headers.map((header) => header.kindKey), ["genotype_evidence", "rule_version", "tool_version"]);
});

test("nodes of one colour sit together even when their types are mixed", () => {
  const model = buildGraphModel(subgraph, new Set(["rule_version", "tool_version"]));
  const versions = model.nodes
    .filter((node) => !node.group)
    .map((node) => nodeKindKey(node.node_type))
    .filter((key) => key === "rule_version" || key === "tool_version");
  assert.deepEqual(versions, [...Array(6).fill("rule_version"), ...Array(6).fill("tool_version")]);
});

test("a header sits above its open colour and moves the nodes down", () => {
  const closed = buildGraphModel(subgraph, new Set());
  const open = buildGraphModel(subgraph, new Set(["genotype_evidence"]));
  const header = open.headers[0];
  const firstGenotype = open.nodes.find((node) => node.node_type === "genotype_evidence");
  assert.ok(header.y < firstGenotype.y);
  assert.ok(open.height > closed.height);
});

test("a small graph has no groups and nothing to open", () => {
  const small = { nodes: subgraph.nodes.slice(0, 4), edges: [] };
  assert.equal(buildGraphModel(small).nodes.some((node) => node.group), false);
  assert.deepEqual(groupableKinds(small), []);
});
