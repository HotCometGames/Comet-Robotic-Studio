# Project conventions

## Application version numbering

Current application version: **0.3.2**.

Use **release.phase.adjustment**, not conventional semantic-versioning meanings:

- **Release**: major released generation. Keep it `0` while the application has not released.
- **Phase**: the current development phase, currently `3`.
- **Adjustment**: small bug fixes and adjustments within the phase, currently `2`. Increment this for subsequent adjustment versions. Reset it to `0` when moving to a new phase.

`package.json` is the authoritative application version. Keep the root version and root package version in `package-lock.json` synchronized. Do not clutter the editor with phase/version badges; any future version display must read package metadata rather than maintain another hardcoded value.

Do not change document format, module definition, asset format, or dependency versions merely to match the application version; those have independent compatibility contracts.

## Project assets

The **Project assets** library contains both scripts and prefabs. Dropping/adding a computing object opens a naming modal first; confirming creates the object, script and named asset together. Cancel creates nothing. Assets show a script icon with the filename underneath, not an inline creation form. Clicking opens the whole project plus script in the editor chosen through an Open With-style icon chooser of detected installed apps; that choice persists across sessions. Browsing for an executable is an optional fallback, never the normal first-use flow. Source editing is external; per-instance variables and reference bindings remain in the inspector.

External editors open only the dedicated project-named directory, not its parent (such as Documents). Script folders use `<project-name>/Scripts/`, without an `.assets` suffix. Preserve external edits when migrating legacy folders.

## Phase 3 project hub

Start in the project hub, not an unsaved editor. Creating a project creates `<location>/<name>/<name>.comet` and its Scripts folder immediately, before opening the editor. Project templates belong in the hub; do not restore the Rover demo/New robotics project buttons in the editor. Keep recent project history in application-local settings. Never overwrite or block on an existing project folder: number collisions as `Name(1)`, `Name(2)`, and so on, with the document named to match.

Deleting from the hub removes the project folder from disk, not just the history entry. Always request explicit confirmation with the exact folder path before deleting, and never delete a loose document's parent folder.
