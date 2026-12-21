// Only the editor primitives used by the admin. No remote scripts or runtime build.
export { Schema, Slice, Fragment } from "prosemirror-model";
export { EditorState } from "prosemirror-state";
export { EditorView } from "prosemirror-view";
export { toggleMark, baseKeymap, splitBlockKeepMarks } from "prosemirror-commands";
export { history, undo, redo } from "prosemirror-history";
export { keymap } from "prosemirror-keymap";
