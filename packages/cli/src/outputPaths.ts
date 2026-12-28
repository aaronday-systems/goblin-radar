import * as fs from "node:fs";
import * as path from "node:path";

interface LabeledPath { label: string; filePath: string | undefined; }

function ensureParentDirectory(outputPath: string, label: string): string {
  const resolvedPath = path.resolve(outputPath);
  const parentDir = path.dirname(resolvedPath);
  let parentStats: fs.Stats;
  let parentLinkStats: fs.Stats;
  try {
    parentLinkStats = fs.lstatSync(parentDir);
    parentStats = fs.statSync(parentDir);
  } catch {
    throw new Error(`Parent directory for ${label} does not exist: ${parentDir}`);
  }
  if (parentLinkStats.isSymbolicLink()) {
    throw new Error(`Parent directory for ${label} must not be a symlink: ${parentDir}`);
  }
  if (!parentStats.isDirectory()) {
    throw new Error(`Parent path for ${label} is not a directory: ${parentDir}`);
  }

  // existsSync follows links and reports false for a dangling output symlink.
  // Inspect the directory entry itself before resolving the output target.
  const linkStats = fs.lstatSync(resolvedPath, { throwIfNoEntry: false });
  if (linkStats) {
    if (linkStats.isSymbolicLink()) {
      throw new Error(`${label} must not be a symlink: ${outputPath}`);
    }
    if (linkStats.isDirectory()) {
      throw new Error(`${label} must be a file path, not a directory: ${outputPath}`);
    }
    return fs.realpathSync.native(resolvedPath);
  }
  return path.join(fs.realpathSync.native(parentDir), path.basename(resolvedPath));
}

function canonicalInputPath(filePath: string): string {
  const resolvedPath = path.resolve(filePath);
  if (!fs.existsSync(resolvedPath)) return resolvedPath;
  return fs.realpathSync.native(resolvedPath);
}

function sameFile(left: string, right: string): boolean {
  if (left === right) return true;
  const leftStats = fs.statSync(left, { throwIfNoEntry: false });
  const rightStats = fs.statSync(right, { throwIfNoEntry: false });
  return Boolean(leftStats && rightStats && leftStats.dev === rightStats.dev && leftStats.ino === rightStats.ino);
}

export function preflightOutputPaths(inputs: LabeledPath[], outputs: LabeledPath[]): Record<string, string> {
  const resolvedInputs = inputs
    .filter((entry): entry is { label: string; filePath: string } => Boolean(entry.filePath))
    .map((entry) => ({ label: entry.label, resolvedPath: canonicalInputPath(entry.filePath) }));
  const resolvedOutputs = outputs
    .filter((entry): entry is { label: string; filePath: string } => Boolean(entry.filePath))
    .map((entry) => ({ label: entry.label, resolvedPath: ensureParentDirectory(entry.filePath, entry.label) }));

  for (let i = 0; i < resolvedOutputs.length; i++) {
    for (let j = i + 1; j < resolvedOutputs.length; j++) {
      if (sameFile(resolvedOutputs[i].resolvedPath, resolvedOutputs[j].resolvedPath)) {
        throw new Error(`${resolvedOutputs[i].label} and ${resolvedOutputs[j].label} must be different paths`);
      }
    }
  }
  for (const output of resolvedOutputs) {
    for (const input of resolvedInputs) {
      if (sameFile(output.resolvedPath, input.resolvedPath)) {
        throw new Error(`${output.label} must not overwrite ${input.label}: ${input.resolvedPath}`);
      }
    }
  }
  return Object.fromEntries(resolvedOutputs.map((entry) => [entry.label, entry.resolvedPath]));
}
