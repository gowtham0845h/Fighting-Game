/**
 * Stage E: Web Worker for off-thread enemy spatial tactical evaluation.
 * Computes LOD distance buckets, squad flank angles, and priority target assignment.
 */

export interface WorkerEnemyInput {
  id: number;
  x: number;
  z: number;
  type: string;
}

export interface WorkerTargetInput {
  id: string;
  x: number;
  z: number;
}

export interface WorkerSpatialRequest {
  reqId: number;
  camX: number;
  camZ: number;
  enemies: WorkerEnemyInput[];
  targets: WorkerTargetInput[];
}

export interface WorkerSpatialResult {
  reqId: number;
  lodCounts: [number, number, number];
  decisions: Record<
    number,
    {
      nearestTargetId: string | null;
      distSq: number;
      camDistSq: number;
      flankAngleOffset: number;
    }
  >;
}

self.onmessage = (ev: MessageEvent<WorkerSpatialRequest>) => {
  const { reqId, camX, camZ, enemies, targets } = ev.data;
  const decisions: WorkerSpatialResult['decisions'] = {};
  const lodCounts: [number, number, number] = [0, 0, 0];

  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    const cdx = e.x - camX;
    const cdz = e.z - camZ;
    const camDistSq = cdx * cdx + cdz * cdz;

    if (camDistSq < 324) lodCounts[0]++;
    else if (camDistSq < 1764) lodCounts[1]++;
    else lodCounts[2]++;

    let bestId: string | null = null;
    let bestDistSq = Infinity;
    for (let j = 0; j < targets.length; j++) {
      const t = targets[j];
      const dx = t.x - e.x;
      const dz = t.z - e.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestId = t.id;
      }
    }

    // Spread multiple pursuers evenly around the target so enemies flank instead of stacking
    const flankAngleOffset = ((i % 7) - 3) * 0.34;
    decisions[e.id] = {
      nearestTargetId: bestId,
      distSq: bestDistSq,
      camDistSq,
      flankAngleOffset,
    };
  }

  const response: WorkerSpatialResult = { reqId, lodCounts, decisions };
  self.postMessage(response);
};
