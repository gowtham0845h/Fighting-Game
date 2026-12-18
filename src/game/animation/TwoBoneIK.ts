import * as THREE from 'three';

const _toTarget = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _orthoPole = new THREE.Vector3();
const _upperDir = new THREE.Vector3();
const _elbowPos = new THREE.Vector3();
const _lowerDir = new THREE.Vector3();
const _localY = new THREE.Vector3();
const _localX = new THREE.Vector3();
const _localZ = new THREE.Vector3();
const _desiredZ = new THREE.Vector3();
const _fallback = new THREE.Vector3();
const _localLowerDir = new THREE.Vector3();
const _upperInv = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();
const _negY = new THREE.Vector3(0, -1, 0);

const _gunFwd = new THREE.Vector3();
const _gunRight = new THREE.Vector3();
const _gunUp = new THREE.Vector3();
const _gunQuatInTorso = new THREE.Quaternion();
const _forearmInTorsoInv = new THREE.Quaternion();

/**
 * Analytical 2-bone Inverse Kinematics solver using the Law of Cosines
 * and pole-vector plane alignment. Zero heap allocations per call.
 *
 * Assumes rest limb hangs along -Y in bone local space.
 * `mode === 'leg'` aligns +Z toward poleDir (knees bend backward away from +Z).
 * `mode === 'arm'` aligns -Z toward poleDir (elbows point outward/back).
 */
export function solveTwoBoneIK(
  upperBone: THREE.Object3D,
  lowerBone: THREE.Object3D,
  rootPosInParent: THREE.Vector3,
  targetPosInParent: THREE.Vector3,
  poleDirInParent: THREE.Vector3,
  L1: number,
  L2: number,
  mode: 'leg' | 'arm',
  weight = 1.0
): void {
  if (weight <= 0.001) return;

  _toTarget.subVectors(targetPosInParent, rootPosInParent);
  const rawDist = _toTarget.length();
  const minDist = Math.abs(L1 - L2) + 0.025;
  const maxDist = (L1 + L2) * 0.992;
  const dist = THREE.MathUtils.clamp(rawDist, minDist, maxDist);

  if (rawDist > 1e-5) {
    _dir.copy(_toTarget).divideScalar(rawDist);
  } else {
    _dir.set(0, -1, 0);
  }

  // Law of cosines for shoulder/hip angle away from target vector
  const cosAlpha = THREE.MathUtils.clamp(
    (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist),
    -1,
    1
  );
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  // Project pole direction perpendicular to _dir
  const dotPole = poleDirInParent.dot(_dir);
  _orthoPole.copy(poleDirInParent).addScaledVector(_dir, -dotPole);
  if (_orthoPole.lengthSq() < 1e-5) {
    _fallback.set(0, 0, mode === 'leg' ? 1 : -1);
    const dotFb = _fallback.dot(_dir);
    _orthoPole.copy(_fallback).addScaledVector(_dir, -dotFb);
    if (_orthoPole.lengthSq() < 1e-5) {
      _orthoPole.set(1, 0, 0);
    }
  }
  _orthoPole.normalize();

  // Middle joint (knee/elbow) direction from root
  _upperDir
    .copy(_dir)
    .multiplyScalar(cosAlpha)
    .addScaledVector(_orthoPole, sinAlpha)
    .normalize();

  // Middle joint position & lower bone vector toward clamped target
  _elbowPos.copy(rootPosInParent).addScaledVector(_upperDir, L1);
  _lowerDir
    .copy(rootPosInParent)
    .addScaledVector(_dir, dist)
    .sub(_elbowPos);
  if (_lowerDir.lengthSq() < 1e-6) {
    _lowerDir.copy(_upperDir);
  } else {
    _lowerDir.normalize();
  }

  // Construct upper bone orthonormal basis where -Y = _upperDir
  _localY.copy(_upperDir).negate();
  if (mode === 'leg') {
    _desiredZ.copy(_orthoPole);
  } else {
    _desiredZ.copy(_orthoPole).negate();
  }
  _localX.crossVectors(_localY, _desiredZ);
  if (_localX.lengthSq() < 1e-6) {
    _localX.set(1, 0, 0);
  } else {
    _localX.normalize();
  }
  _localZ.crossVectors(_localX, _localY).normalize();

  _mat4.makeBasis(_localX, _localY, _localZ);

  if (weight >= 0.999) {
    upperBone.quaternion.setFromRotationMatrix(_mat4);
  } else {
    _upperInv.setFromRotationMatrix(_mat4);
    upperBone.quaternion.slerp(_upperInv, weight);
  }

  // Solve lower bone rotation in upperBone local space
  _upperInv.copy(upperBone.quaternion).invert();
  _localLowerDir.copy(_lowerDir).applyQuaternion(_upperInv).normalize();

  if (weight >= 0.999) {
    lowerBone.quaternion.setFromUnitVectors(_negY, _localLowerDir);
  } else {
    _gunQuatInTorso.setFromUnitVectors(_negY, _localLowerDir);
    lowerBone.quaternion.slerp(_gunQuatInTorso, weight);
  }
}

/**
 * Aligns weaponPivot (child of rightForearm) so the firearm barrel (+Z)
 * points accurately along `desiredForwardInTorso` with up vector `desiredUpInTorso`.
 */
export function alignWeaponInTorsoSpace(
  rightArm: THREE.Object3D,
  rightForearm: THREE.Object3D,
  weaponPivot: THREE.Object3D,
  desiredForwardInTorso: THREE.Vector3,
  desiredUpInTorso: THREE.Vector3,
  weight = 1.0
): void {
  if (weight <= 0.001) return;

  _gunFwd.copy(desiredForwardInTorso).normalize();
  _gunRight.crossVectors(desiredUpInTorso, _gunFwd);
  if (_gunRight.lengthSq() < 1e-6) {
    _gunRight.set(1, 0, 0);
  } else {
    _gunRight.normalize();
  }
  _gunUp.crossVectors(_gunFwd, _gunRight).normalize();

  _mat4.makeBasis(_gunRight, _gunUp, _gunFwd);
  _gunQuatInTorso.setFromRotationMatrix(_mat4);

  // forearmInTorso = rightArm.quaternion * rightForearm.quaternion
  _forearmInTorsoInv
    .multiplyQuaternions(rightArm.quaternion, rightForearm.quaternion)
    .invert();

  if (weight >= 0.999) {
    weaponPivot.quaternion.multiplyQuaternions(_forearmInTorsoInv, _gunQuatInTorso);
  } else {
    _upperInv.multiplyQuaternions(_forearmInTorsoInv, _gunQuatInTorso);
    weaponPivot.quaternion.slerp(_upperInv, weight);
  }
}

/**
 * Transforms a local point inside weaponPivot into torso space without needing
 * a full scene-graph updateMatrixWorld traversal.
 */
export function weaponLocalToTorso(
  localPt: THREE.Vector3,
  weaponPivot: THREE.Object3D,
  rightForearm: THREE.Object3D,
  rightArm: THREE.Object3D,
  out: THREE.Vector3
): THREE.Vector3 {
  out
    .copy(localPt)
    .applyQuaternion(weaponPivot.quaternion)
    .add(weaponPivot.position)
    .applyQuaternion(rightForearm.quaternion)
    .add(rightForearm.position)
    .applyQuaternion(rightArm.quaternion)
    .add(rightArm.position);
  return out;
}
