// the dependency graph groups similar nodes until a group is opened
import assert from "node:assert/strict";
import test from "node:test";

import { buildGraphModel, groupableTypes } from "../graph.mjs";

const subgraph = {
  nodes: [
    { key: "c", node_type: "case", node_id: "CASE_1", node_version: null },
    { key: "g1", node_type: "genotype_evidence", node_id: "GENO_1", node_version: null },
    { key: "g2", node_type: "genotype_evidence", node_id: "GENO_2", node_version: null },
    { key: "g3", node_type: "genotype_evidence", node_id: "GENO_3", node_version: null },
    { key: "r", node_type: "interpretation_rule", node_id: "RULE_1", node_version: "V1" },
  ],
  edges: [
    { source: "c", target: "g1", dep_type: "input", edge_type: "evidence" },
    { source: "c", target: "g2", dep_type: "input", edge_type: "evidence" },
    { source: "c", target: "g3", dep_type: "input", edge_type: "evidence" },
    { source: "c", target: "r", dep_type: "support", edge_type: "rule" },
  ],
};

test("only types with several nodes can be grouped", () => {
  assert.deepEqual(groupableTypes(subgraph), ["genotype_evidence"]);
});

test("similar nodes show as one box with the number of nodes", () => {
  const model = buildGraphModel(subgraph);
  assert.equal(model.nodes.length, 3);

  const group = model.nodes.find((node) => node.group);
  assert.equal(group.count, 3);
  assert.equal(group.subtitle, "3 nodes · select to open");
});

test("links to a group count once, with how many there were", () => {
  const model = buildGraphModel(subgraph);
  const toGroup = model.edges.filter((edge) => edge.target === "group:genotype_evidence");
  assert.equal(toGroup.length, 1);
  assert.equal(toGroup[0].count, 3);
});

test("opening a type shows every node again", () => {
  const model = buildGraphModel(subgraph, new Set(["genotype_evidence"]));
  assert.equal(model.nodes.length, 5);
  assert.equal(model.nodes.some((node) => node.group), false);
  assert.equal(model.edges.length, 4);
});
