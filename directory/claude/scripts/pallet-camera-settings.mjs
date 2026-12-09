// Camera settings a Pallet Vision camera takes remotely (pallet-vision PalletVisionSettingsApplier), by
// category. The app stores zoom, focus and exposure compensation as sent, with no range check of its own,
// so every value is checked here before Zira sends it. The same ranges guard Zira web's Camera tab.
const number = (min, max, label, also) => ({ kind: "number", min, max, label, ...(also === undefined ? {} : { also }) });
const whole = (min, max, label, also) => ({ kind: "integer", min, max, label, ...(also === undefined ? {} : { also }) });
const flag = label => ({ kind: "boolean", label });
export const PALLET_CAMERA_SETTINGS = {
  camera: {
    zoomLevel: number(0.1, 100, "Zoom (1 is no zoom; the camera keeps the nearest zoom its lens supports)"),
    focus: number(0, 100, "Fixed focus distance (0 is far, higher is closer), or -1 for autofocus", -1),
    shutterSpeed: whole(100000, 1000000000, "Shutter time in nanoseconds, or -1 for automatic exposure", -1),
    manualIso: whole(25, 51200, "ISO used with a manual shutter, or -1 to derive it", -1),
    manualIsoLocked: flag("Keep the manual ISO fixed"),
    exposureTime: whole(-24, 24, "Exposure compensation steps (0 is none; ignored with a manual shutter)"),
    fps: whole(1, 240, "Frame rate (the camera uses the nearest rate it supports)"),
    flashlight: flag("Flashlight on during capture"),
    previewRotationDegrees: { kind: "choice", options: [0, 90, 180, 270], label: "Preview rotation in degrees" },
    analysisFrameRotationDegrees: whole(0, 359, "Analysis frame rotation in degrees"),
  },
  sampling: {
    snapshotJpegQuality: whole(80, 100, "JPEG quality of QA snapshots"),
  },
};

const plain = v => !!v && typeof v === "object" && !Array.isArray(v);
const range = s => s.kind === "boolean" ? "true or false" : s.kind === "choice" ? `one of ${s.options.join(", ")}`
  : `${s.kind === "integer" ? "a whole number" : "a number"} from ${s.min} to ${s.max}${s.also === undefined ? "" : `, or ${s.also}`}`;
function valid(spec, v) {
  if (spec.kind === "boolean") return typeof v === "boolean";
  if (spec.kind === "choice") return spec.options.includes(v);
  if (typeof v !== "number" || !Number.isFinite(v)) return false;
  if (v === spec.also) return true;
  return (spec.kind !== "integer" || Number.isInteger(v)) && v >= spec.min && v <= spec.max;
}

// The settings patch, by category, for a Pallet Vision `settings.apply`; throws with what is wrong.
export function palletCameraSettings(given) {
  const known = Object.entries(PALLET_CAMERA_SETTINGS).map(([c, keys]) => `${c}: ${Object.keys(keys).join(", ")}`).join("; ");
  if (!plain(given) || Object.keys(given).some(k => k !== "settings") || !plain(given.settings) || !Object.keys(given.settings).length)
    throw new Error(`--params is {"settings": {"camera": {…}}} with the camera settings to change (${known}).`);
  const out = {};
  for (const [category, fields] of Object.entries(given.settings)) {
    const specs = PALLET_CAMERA_SETTINGS[category];
    if (!specs || !plain(fields) || !Object.keys(fields).length)
      throw new Error(`${category} is not a camera settings group that can be changed from chat (${known}). Other settings stay in Zira's Remote Control tab.`);
    for (const [key, v] of Object.entries(fields)) {
      const spec = specs[key];
      if (!spec) throw new Error(`${category}.${key} cannot be changed from chat (${known}). Other settings stay in Zira's Remote Control tab.`);
      if (!valid(spec, v)) throw new Error(`${category}.${key} must be ${range(spec)}.`);
      (out[category] ??= {})[key] = v;
    }
  }
  const camera = out.camera ?? {};
  if (camera.shutterSpeed > 0 && camera.exposureTime !== undefined && camera.exposureTime !== 0)
    throw new Error("Exposure compensation is ignored with a manual shutter; send one or the other.");
  return { settings: out };
}

// What the camera's settings-status reply says about a patch: every key applied or unchanged, or which it skipped.
export function palletSettingsOutcome(reply, sent) {
  const meta = plain(reply?.meta) ? reply.meta : {};
  const names = group => Object.entries(plain(meta[group]) ? meta[group] : {}).flatMap(([c, keys]) => plain(keys) ? Object.keys(keys).map(k => `${c}.${k}`) : []);
  const applied = names("applied"), unchanged = names("unchanged");
  const skipped = Object.entries(plain(meta.skipped) ? meta.skipped : {}).flatMap(([c, keys]) =>
    plain(keys) ? Object.entries(keys).map(([k, why]) => ({ setting: `${c}.${k}`, reason: String(why).slice(0, 80) })) : []);
  const wanted = Object.entries(sent ?? {}).flatMap(([c, keys]) => Object.keys(keys).map(k => `${c}.${k}`));
  const unanswered = wanted.filter(n => !applied.includes(n) && !unchanged.includes(n) && !skipped.some(s => s.setting === n));
  return { applied, unchanged, skipped, unanswered, complete: !skipped.length && !unanswered.length };
}
