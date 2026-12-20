const tracks = {
  dawn: 'Playful polished electronic software ad. 120 BPM, 4/4. Immediate glass mallet hook with warm electric piano. Tight soft kick, short syncopated plucky synth bass and precise rim clicks arrive at 2 seconds. Sparkling chiptune arpeggio lifts into a sunny major 7 chord at 8s. Resolve on a satisfying final chord at 18 seconds and let the last two seconds ring into silence. Elegant, crisp, tactile, optimistic. No voice, no cinematic impacts.',
  bounce:
    'Bright minimal electronic funk instrumental for a warm playful software launch. Exactly 120 bpm, 10 bars, 4/4. Instant bouncy clean analog bassline, short pizzicato muted chords, precise dry snaps and brushed hi hats. Gentle sparkling synth flourish in the middle. Bright keyboard melody joins at the halfway point, final upbeat chord with a short clean tail at 18 seconds.',
  glow: 'A warm, very modern instrumental beat, clean and playful, 120 bpm. Immediate marimba pattern with soft plucked guitar, warm bass and a crisp breakbeat, electronic details like tiny pixel lights. Lift the melody in the second half. Two note resolution at 18 seconds, then let it decay naturally.',
}
const effects = {
  type: [
    1.45,
    'A tight fast burst of soft thocky mechanical keyboard typing. Quiet, clean individual key taps, uneven natural rhythm. Dry close microphone. No room noise.',
  ],
  tap: [
    0.5,
    'One short, tight, satisfyingly soft mechanical mouse click at the very start. Dry and isolated.',
  ],
  pop: [
    0.5,
    'One friendly little rounded digital bubble pop, soft and plucky with a quick rising pitch. Clean UI interaction sound at the start.',
  ],
  swoop: [
    0.8,
    'A single smooth silky air swish, short and elegant, passing rapidly from left to right, a soft airy tail. No impact.',
  ],
  dawnRise: [
    1.65,
    'A soft shimmering ascending electronic glissando of tiny bright pixels, like a digital sunrise. Feather light, resolving into a short airy sparkle.',
  ],
  count: [
    0.85,
    'A very quick run of precise light wooden ticks in a mechanical counter, accelerating then stopping sharply. Clean and isolated.',
  ],
  ready: [
    1.5,
    'A delightful tiny sonic logo. Two very clear crystalline mallet notes a fifth apart ascending, the first short and the second with a gentle warm resonant decay. Pure, minimal, elegant app notification.',
  ],
}
function job(name, endpoint, body) {
  return { name, endpoint, body }
}
export const music = Object.entries(tracks).map(([name, prompt]) =>
  job(name, 'music', {
    prompt,
    music_length_ms: 20000,
    force_instrumental: true,
    model_id: 'music_v1',
  }),
)
export const kit = Object.entries(effects).map(([name, [duration_seconds, text]]) =>
  job(name, 'sound-generation', {
    text,
    duration_seconds,
    prompt_influence: 0.45,
    model_id: 'eleven_text_to_sound_v2',
  }),
)
