Voices for the radio. `make_phrases.py` writes `data/radio/phrases.json`; `build_voice.py` records it.
Both are only needed to change or add lines; the game uses the finished files. How to run: top of `build_voice.py`.
Stress: Piper puts it wrong in some words (imperatives such as измените, уходите). Those are given as phonemes in
`ST` in `make_phrases.py`. Print `voice.phonemize(text)` for every new line and check the stress mark (ˈ).
Look at the other phonemes too: a stray `"` and a hard `ɭ` where ль is written. `ST_MISSION` corrects those of the mission.
`p.int.call` is English, written in Russian sounds. The Russian recogniser cannot judge it, and every run gives another take: the clip in
`data/radio/audio` is the one the user chose. Do not record it again without asking.
