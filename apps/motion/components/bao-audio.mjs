// The same two pitches introduce and close each cut. Isolate the glass transient in the original
// ElevenLabs badge, then retune the 786 Hz partial to D5 and A5. Only the last note rings out.
export function bookends(place, opening = 0, closing = 35.5) {
  const filter = 'bandpass=f=786:w=52:t=h,bandpass=f=786:w=67:t=h'
  for (const [base, end] of [
    [opening, false],
    [closing, true],
  ]) {
    const t = base + (end ? 0.31 : 0.245)
    place('pop', t - 0.041, -18, { speed: 0.94 })
    place('ready', t, -7.3, { filter, speed: 587.33 / 786, len: 0.27, fade: 0.14, attack: 0.004 })
    const second = t + 0.355
    place('ready', second, -9.4, { filter, speed: 880 / 786, len: 0.56, fade: 0.22 })
    place('ready', second, -21, { speed: 880 / 786, len: 0.35, fade: 0.16 })
    for (let i = 1; i <= (end ? 7 : 3); i++) {
      place('ready', second + i * 0.139, -16.7 - i * 3, {
        speed: 880 / 786,
        filter,
        pan: i % 2 ? 0.4 : -0.4,
        len: 0.61,
        fade: 0.17,
      })
    }
  }
}
