// Ham predictions are measurements/calculations, not a generative narration task.
// Only this verified text is sent to the already-configured local TTS engine.
export function hamSpeechText(result) {
  if (!result?.ok) return `I couldn't complete the ham satellite request. ${String(result?.error || 'Please try again.').slice(0, 400)}`;
  if (!result.count) return [result.freshnessWarning, 'No qualifying passes were found in that search window. Try another satellite, a lower minimum elevation, or a longer search up to seven days.'].filter(Boolean).join(' ');
  if (result.action === 'plan_ham_passes') {
    if (!result.spokenSummary) throw new Error('No verified pass announcement available. See the Ham Radio panel.');
    return String(result.spokenSummary).slice(0, 1400);
  }
  const pass = result.passes?.[0], radio = pass?.radios?.[0];
  if (!pass || !radio) return 'Radio setup is unavailable for that pass. Check the Ham Radio panel and operator instructions.';
  const frequency = range => {
    if (!Array.isArray(range) || range.length !== 2 || !range.every(Number.isFinite)) throw new Error('Invalid radio frequency in pass result');
    return range[0] === range[1] ? String(range[0]) : `${range[0]} to ${range[1]}`;
  };
  const when = (result.freshnessWarning ? ' ' + result.freshnessWarning : '') + (pass.start?.utc ? ` Its useful window starts ${new Date(pass.start.utc).toUTCString().replace('GMT', 'UTC')}, from ${pass.start.azimuthTrue} degrees true azimuth.` : '');
  return `Pass ${pass.index} is ${pass.satellite}.${when} ${pass.radios.length > 1 ? `There are ${pass.radios.length} cataloged setups; the first` : 'The listed setup'} uses your transmitter on ${frequency(radio.uplinkMHz)} megahertz, ${radio.uplinkMode}, and your receiver on ${frequency(radio.downlinkMHz)} megahertz, ${radio.downlinkMode}. ${pass.operatingNote || 'Verify the active mode with the operator.'} ${radio.frequencyWarning || ''} Full pointing, Doppler, and other setups are in Ham Radio.`.slice(0, 1800);
}
