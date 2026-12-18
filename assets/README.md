# IRON REALM: Last Fighters — 3D Asset & Audio Drop-In Guide

The engine automatically generates high-detail PBR procedural placeholders for all characters, maps, HDRIs, and SFX so the game runs out of the box with zero missing files.

When you drop real `.glb` / `.fbx` / `.hdr` / `.png` / `.mp3` assets into the folders below and list them in `/assets/manifest.json`, the engine's `AssetLoader` automatically swaps them in at runtime (with Mixamo bone retargeting for animations!).

## Folder Structure

```
/assets/
  manifest.json                 <-- Registers custom files to load at runtime
  /models/
    /heroes/                    <-- Playable hero GLB models (bulwark.glb, forge_x.glb, thunderborn.glb, titan_rage.glb, widow_7.glb, hawkshot.glb)
    /enemies/                   <-- Enemy & Warlord GLB models (grunt.glb, shield_guard.glb, heavy_brute.glb, warlord.glb)
    /props/                     <-- Crates, barrels, barricades, shields, hammers, weapons
    /environments/              <-- Custom courtyard / citadel / open-world island meshes
  /animations/                  <-- Mixamo-compatible GLB/FBX clips (idle.glb, run.glb, attack_light.glb, dodge.glb, special.glb)
  /textures/                    <-- PBR texture sets (*_albedo.png, *_normal.png, *_roughness.png, *_ao.png)
  /hdr/                         <-- Equirectangular HDRI sky/lighting maps (courtyard.hdr, night.hdr, snow.hdr, lava.hdr, storm.hdr)
  /audio/                       <-- Custom weapon/ability/music tracks (.ogg / .mp3 / .wav)
```

## Recommended Free Asset Sources

1. **Mixamo (Characters & Skeletal Animations)** — https://www.mixamo.com
   - Download rigged humanoid characters or animations as **FBX for Unity / FBX Binary** or convert to **GLB** in Blender.
   - `AssetLoader.createMixerWithRetarget()` normalizes `mixamorig:` bone names (`mixamorigHips`, `mixamorigSpine`, `mixamorigLeftArm`, etc.) directly onto the fighter rig.
2. **Poly Haven (HDRIs, PBR Textures & Models)** — https://polyhaven.com
   - Download 1K/2K `.hdr` maps (e.g., *kloppenheim_06_puresky*, *moonless_golf*, *snowy_park_01*, *hansaplatz*) and drop them in `/assets/hdr/`.
   - Download Stone, Metal, Concrete, and Ground PBR sets into `/assets/textures/`.
3. **Sketchfab (CC-Licensed Hero Armor, Weapons & Sci-Fi Props)** — https://sketchfab.com (filter by *Downloadable* + *CC Attribution* -> export `.glb`).
4. **Quaternius & Kenney (Stylized / Low-Poly Weapons & Props)** — https://quaternius.com / https://kenney.nl/assets
5. **Freesound & Pixabay (Combat SFX & Ambient Loops)** — https://freesound.org / https://pixabay.com/sound-effects/

## Enabling Drop-In Assets

Add filenames to `/assets/manifest.json`, for example:

```json
{
  "models": {
    "heroes": {
      "bulwark": "/assets/models/heroes/bulwark.glb"
    },
    "enemies": {},
    "props": {},
    "environments": {}
  },
  "animations": {
    "idle": "/assets/animations/idle.glb",
    "run": "/assets/animations/run.glb"
  },
  "textures": {},
  "hdr": {
    "courtyard": "/assets/hdr/courtyard.hdr"
  },
  "audio": {}
}
```
