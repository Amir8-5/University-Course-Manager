"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_UNIVERSITY_ID, loadSavedUniversity, type UniversityId } from "./universities";

const neverChanges = () => () => {};

/** The university remembered in this browser. The server can't know it, so it renders the default. */
export function useSavedUniversity(): UniversityId {
  return useSyncExternalStore(neverChanges, loadSavedUniversity, () => DEFAULT_UNIVERSITY_ID);
}
