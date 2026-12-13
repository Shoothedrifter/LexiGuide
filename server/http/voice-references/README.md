# Character voice references

LexiGuide uses these CC0 reference clips for server-side CosyVoice2 synthesis. Regenerate a character's bundled preview through `/api/tts` after changing its reference so the preview and dialogue use the same voice.

- Claire uses Amber, an original synthetic voice from the [Kokoro Voices catalog](https://github.com/n33kos/kokoro-voices). The MP3 comes from its [English sample](https://github.com/n33kos/kokoro-voices/blob/main/samples/af_amber.wav). Diana uses the `claire` CosyVoice2 preset.
- Bella uses Kathleen, a U.S. English voice donated for TTS in the [Kathleen voice dataset](https://github.com/rhasspy/dataset-voice-kathleen). The MP3 joins the [first recording](https://github.com/rhasspy/dataset-voice-kathleen/blob/master/data/arctic_a0019_1592748118.wav) and [second recording](https://github.com/rhasspy/dataset-voice-kathleen/blob/master/data/arctic_a0023_1592748016.wav) with a brief pause and normalized gain.

Both clips are encoded as mono 24 kHz MP3. Their transcripts are paired with the audio in the voice proxy.
