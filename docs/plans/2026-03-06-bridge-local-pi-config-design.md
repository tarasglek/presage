# Bridge Local Pi Config Design

## Goal
Give `signal-agent-bridge` its own Pi config directory at `signal-agent-bridge/.pi/agent/`, initialized from `~/.pi/agent/*.json`, while still allowing Pi to load global skills separately.

## Recommended Approach
Use a bridge-local Pi home/config root and bootstrap missing JSON config files into it on startup.

## Architecture
- Bridge-local Pi root: `signal-agent-bridge/.pi`
- Bridge-local agent config dir: `signal-agent-bridge/.pi/agent`
- Bootstrap source: `~/.pi/agent/*.json`
- Bootstrap behavior: copy only missing JSON files, do not overwrite existing bridge-local config
- Pi launch behavior: run Pi with environment configured so it uses `signal-agent-bridge/.pi` as its config/home root
- Skills: continue passing skill paths explicitly, so global `~/.pi/agent/skills` can still be used alongside bridge-local skills

## Notes
- This keeps auth/settings separate from the user’s global Pi config
- Initial bridge config mirrors `~/.pi/agent/auth.json` and `~/.pi/agent/settings.json`
- Future edits in bridge-local `.pi/agent/*.json` stay local to the bridge
