const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());

// Serve frontend
app.use(express.static(path.join(__dirname, '../client')));

// ── Identity ──────────────────────────────────────────────────────────────────
const USER_ID = 'rishiraj_12082005';           // fullname_ddmmyyyy
const EMAIL_ID = 'rr1158@srmist.edu.in';        // college email
const COLLEGE_ROLL_NUMBER = 'RA2311003010188';  // college roll number

// ── Validation ────────────────────────────────────────────────────────────────
function isValidEntry(raw) {
  const s = raw.trim();
  // Must be exactly X->Y where X and Y are single uppercase letters, X≠Y
  return /^[A-Z]->[A-Z]$/.test(s);
}

// ── Process /bfhl ─────────────────────────────────────────────────────────────
app.post('/bfhl', (req, res) => {
  const data = req.body.data;

  if (!Array.isArray(data)) {
    return res.status(400).json({ error: 'data must be an array' });
  }

  const invalid_entries = [];
  const duplicate_edges = [];
  const seenEdges = new Set();           // for duplicate detection
  const validEdges = [];                 // [parent, child] pairs

  for (const raw of data) {
    if (typeof raw !== 'string') {
      invalid_entries.push(String(raw));
      continue;
    }

    const trimmed = raw.trim();

    if (!isValidEntry(trimmed)) {
      // self-loop A->A is also invalid
      invalid_entries.push(raw);
      continue;
    }

    const [parent, child] = trimmed.split('->');

    // self-loop guard (already caught by regex since X≠Y enforced, but keep safe)
    if (parent === child) {
      invalid_entries.push(raw);
      continue;
    }

    const edgeKey = `${parent}->${child}`;
    if (seenEdges.has(edgeKey)) {
      // Push to duplicate_edges only once
      if (!duplicate_edges.includes(edgeKey)) {
        duplicate_edges.push(edgeKey);
      }
    } else {
      seenEdges.add(edgeKey);
      validEdges.push([parent, child]);
    }
  }

  // ── Build adjacency + parent tracking ──────────────────────────────────────
  // Diamond / multi-parent: first encountered parent wins
  const children = {};    // parent -> [children]
  const parentOf = {};    // child -> parent (first only)
  const allNodes = new Set();

  for (const [p, c] of validEdges) {
    allNodes.add(p);
    allNodes.add(c);

    // multi-parent: if child already has a parent, discard this edge silently
    if (parentOf[c] !== undefined) continue;

    parentOf[c] = p;
    if (!children[p]) children[p] = [];
    children[p].push(c);
  }

  // ── Find roots ─────────────────────────────────────────────────────────────
  // A root is a node never appearing as child
  const roots = [...allNodes].filter(n => parentOf[n] === undefined);

  // ── Group nodes by connected component ────────────────────────────────────
  // Build undirected adjacency for grouping
  const adj = {};
  for (const n of allNodes) adj[n] = new Set();
  for (const [p, c] of validEdges) {
    // Only add edges that were accepted (not silently discarded)
    if (parentOf[c] === p) {
      adj[p].add(c);
      adj[c].add(p);
    }
  }

  function bfsGroup(start, visited) {
    const group = new Set();
    const queue = [start];
    while (queue.length) {
      const node = queue.shift();
      if (visited.has(node)) continue;
      visited.add(node);
      group.add(node);
      for (const nb of (adj[node] || [])) queue.push(nb);
    }
    return group;
  }

  const visited = new Set();
  const groups = [];
  for (const n of allNodes) {
    if (!visited.has(n)) {
      groups.push(bfsGroup(n, visited));
    }
  }

  // ── Cycle detection (DFS on directed graph) ────────────────────────────────
  function hasCycle(groupNodes) {
    const color = {}; // 0=white,1=gray,2=black
    for (const n of groupNodes) color[n] = 0;

    function dfs(u) {
      color[u] = 1;
      for (const v of (children[u] || [])) {
        if (color[v] === 1) return true;
        if (color[v] === 0 && dfs(v)) return true;
      }
      color[u] = 2;
      return false;
    }

    for (const n of groupNodes) {
      if (color[n] === 0 && dfs(n)) return true;
    }
    return false;
  }

  // ── Build nested tree ──────────────────────────────────────────────────────
  function buildTree(node) {
    const obj = {};
    for (const c of (children[node] || [])) {
      obj[c] = buildTree(c);
    }
    return obj;
  }

  function treeDepth(node) {
    const kids = children[node] || [];
    if (kids.length === 0) return 1;
    return 1 + Math.max(...kids.map(treeDepth));
  }

  // ── Assemble hierarchies ───────────────────────────────────────────────────
  const hierarchies = [];

  for (const group of groups) {
    const groupRoots = [...roots].filter(r => group.has(r));
    const cyclic = hasCycle(group);

    if (cyclic) {
      // Find "root": lexicographically smallest node in group
      const root = [...group].sort()[0];
      hierarchies.push({ root, tree: {}, has_cycle: true });
    } else {
      // Could be multiple roots in one component (shouldn't happen in tree, but handle)
      for (const root of (groupRoots.length ? groupRoots : [[...group].sort()[0]])) {
        const tree = {};
        tree[root] = buildTree(root);
        const depth = treeDepth(root);
        hierarchies.push({ root, tree, depth });
      }
    }
  }

  // ── Summary ────────────────────────────────────────────────────────────────
  const nonCyclic = hierarchies.filter(h => !h.has_cycle);
  const cyclic = hierarchies.filter(h => h.has_cycle);

  let largest_tree_root = '';
  if (nonCyclic.length > 0) {
    const sorted = [...nonCyclic].sort((a, b) => {
      if (b.depth !== a.depth) return b.depth - a.depth;
      return a.root < b.root ? -1 : 1;
    });
    largest_tree_root = sorted[0].root;
  }

  const summary = {
    total_trees: nonCyclic.length,
    total_cycles: cyclic.length,
    largest_tree_root
  };

  return res.json({
    user_id: USER_ID,
    email_id: EMAIL_ID,
    college_roll_number: COLLEGE_ROLL_NUMBER,
    hierarchies,
    invalid_entries,
    duplicate_edges,
    summary
  });
});

// Fallback — serve index.html for any non-API route
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../client/index.html'));
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
