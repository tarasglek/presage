# Home Assistant Plants Dashboard Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Create a dedicated Home Assistant Plants dashboard containing eight color-coded soil-moisture gauges.

**Architecture:** Use Home Assistant's authenticated WebSocket API to create a storage-mode Lovelace dashboard at `plants`, then save a single-view configuration with eight built-in gauge cards. Read the configuration back through the same API and validate card count, entities, and thresholds.

**Tech Stack:** Home Assistant WebSocket API, Node.js built-in WebSocket client, Lovelace gauge cards

---

### Task 1: Inspect dashboard state

**Files:**
- No repository files modified

**Step 1: Authenticate to Home Assistant**

Connect to `ws://localhost:8123/api/websocket`, receive `auth_required`, and send the bearer token from `HASS_LONG_LIVED_TOKEN`.

**Step 2: List existing dashboards**

Send `{"id":1,"type":"lovelace/dashboards/list"}`.

**Step 3: Check for URL collision**

Confirm no unrelated dashboard already uses `url_path: "plants"`. If a Plants dashboard exists, update it rather than creating a duplicate.

### Task 2: Create or update the Plants dashboard

**Files:**
- No repository files modified

**Step 1: Create the dashboard when absent**

Send a `lovelace/dashboards/create` command with title `Plants`, URL path `plants`, icon `mdi:flower`, sidebar visibility enabled, and storage mode.

**Step 2: Save the Lovelace configuration**

Save one view containing these gauge cards:

- `sensor.gw1200a_soil_moisture_1`: red 0, green 24, blue 41
- `sensor.gw1200a_soil_moisture_2`: red 0, green 24, blue 41
- `sensor.plants_soil_moisture_3`: red 0, green 45, blue 56
- `sensor.plants_soil_moisture_4`: red 0, green 45, blue 56
- `sensor.plants_soil_moisture_5`: red 0, green 10, blue 21
- `sensor.plants_soil_moisture_6`: red 0, green 10, blue 21
- `sensor.plants_soil_moisture_7`: red 0, green 10, blue 21
- `sensor.plants_soil_moisture_8`: red 0, green 5, blue 11

Each gauge has a 0–100 range and uses its concise plant/location name as the card title.

### Task 3: Verify the dashboard

**Files:**
- No repository files modified

**Step 1: Retrieve saved configuration**

Send `{"type":"lovelace/config","url_path":"plants"}` with a new request ID.

**Step 2: Validate structure**

Confirm there is one view and exactly eight cards, all cards have `type: "gauge"`, and each expected soil-moisture entity occurs exactly once.

**Step 3: Validate thresholds**

Compare every card's `severity.green` and `severity.blue` values against the approved ranges. Confirm no battery or room-climate entity is present.

**Step 4: Report result**

Provide the dashboard path and summarize verification. If Home Assistant rejects a WebSocket command, report the exact API error and do not claim completion.
