# Debvulns Exporter Local Host Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Install and verify the official debvulns exporter on this Debian host without changing Prometheus.

**Architecture:** Install the pinned upstream PyPI package with the existing `uv` binary into `/opt/uv-tools`, exposing upstream's expected executable at `/usr/local/bin/debvulns-exporter`. Run the unmodified upstream systemd unit as a dedicated `debvulns` user with its writable cache under `/var/cache/debvulns-exporter`.

**Tech Stack:** Debian 13, uv 0.11.7, debvulns 0.2.1, systemd, curl

---

### Task 1: Confirm prerequisites and absence of conflicts

1. Verify `uv`, Python 3.11+, systemd, `dpkg-query`, passwordless sudo, free TCP port 9222, and no existing service/user/install.
2. Record the current Prometheus container state so verification can prove it was not changed.

### Task 2: Install the official release in an isolated uv tool directory

1. Run the existing uv binary under sudo with `UV_TOOL_DIR=/opt/uv-tools` and `UV_TOOL_BIN_DIR=/usr/local/bin`.
2. Install exactly `debvulns==0.2.1` using `/usr/bin/python3` and prohibit Python downloads.
3. Verify `/usr/local/bin/debvulns-exporter` resolves to the isolated tool and reports usable help/version metadata.

### Task 3: Install the upstream service

1. Create the upstream-documented system account `debvulns` with no home and a nologin shell.
2. Create `/var/cache/debvulns-exporter` owned by `debvulns:debvulns` with mode 0750.
3. Copy the unmodified upstream `contrib/systemd/debvulns-exporter.service` to `/etc/systemd/system/`.
4. Confirm the installed unit is byte-identical to upstream.
5. Reload systemd and enable/start the service.

### Task 4: Verify service and direct endpoints

1. Wait for `/-/healthy` to return HTTP 200.
2. Wait for the initial scan and `/-/ready` to return HTTP 200, allowing for upstream downloads.
3. Fetch `/metrics`, require HTTP 200, and check exporter metadata, scan status, installed-package count, and vulnerability metrics.
4. Inspect service status and recent journal logs for failures.
5. Confirm the process runs as `debvulns`, the cache is writable only at the intended location, port 9222 is listening, and Prometheus container identity/state is unchanged.
