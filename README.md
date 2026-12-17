# SimpleMermaid

MediaWiki extension for rendering Mermaid diagrams from a CDN.

## Installation

`LocalSettings.php`

```php
wfLoadExtension( 'SimpleMermaid' );
```

## Usage

```wiki
<mermaid>
flowchart TD
	Start --> Check{OK?}
	Check -->|yes| Done
	Check -->|no| Retry
</mermaid>
```

Optional alignment:

```wiki
<mermaid align="center">
graph LR
	A --> B
</mermaid>
```

## UI Controls

- Diagram overlay buttons: `Copy`, `Open diagram`
- Copy button: shows `Copied` feedback after copying the Mermaid source
- Open diagram: opens the rendered diagram in a dialog, when the browser supports native dialogs
- Dialog controls: zoom in/out, pan in each direction, reset the view, and close the dialog
- Dialog navigation: the diagram can also be panned with its scrollbars
- Dark mode: Mermaid theme follows MediaWiki skin theme classes, and component colors follow Codex design tokens

## Staged diagrams and synchronized groups

A `<mermaid>` tag can contain an explicitly staged sequence of complete Mermaid diagrams. Select a stage to replace the displayed diagram. Each stage may have a different native diagram type. The `sequence` wrapper belongs to SimpleMermaid, not the Mermaid language.

```wiki
<mermaid group="project">
sequence
stage plan "Plan"
  flowchart LR
    A[Proposal] --> B[Review]
stage build "Build"
  flowchart LR
    A[Approved] --> B[Implementation]
</mermaid>

<mermaid group="project">
sequence
stage plan "Plan"
  pie
    "Remaining": 80
    "Complete": 20
stage build "Build"
  pie
    "Remaining": 35
    "Complete": 65
</mermaid>
```

Every stage header is unindented and contains a unique ID and a double-quoted label. Indent the entire Mermaid payload by at least two spaces; nested Mermaid indentation and YAML frontmatter are retained. IDs match `[A-Za-z][A-Za-z0-9_-]{0,63}`. The wrapper accepts 1–12 stages and up to 16,000 JavaScript string characters; nested sequences are unsupported.

The optional `group` attribute synchronizes staged diagrams on the same page. All group members must have exactly the same stage IDs, order and labels; a mismatched member reports an error rather than altering the existing group. A sequence without a group is independent. Groups are page-local, and stage selection is not persisted after reload. The first stage is selected initially. Copy copies the full sequence source. Fullscreen uses the current live diagram and stage selector. Printing shows the currently rendered stage with its caption, hiding stage controls. If an asynchronous stage render has not completed, wait for it before printing; the print stylesheet identifies a pending stage. Ordinary non-sequence Mermaid tags continue to use the original rendering path.
