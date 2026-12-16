import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { parseRulesPage } from './engine/parseRulesPage.js';

// Why this module exists
// ----------------------
// Sentriage is a Jira app with Confluence declared as an optional Atlassian
// app. Reading the rules page from a Jira resolver with
// asApp().requestConfluence() returns 401 on our test site, even with the
// app installed in Confluence (another Codegeist 2026 entrant reports the
// same, unresolved, on the Atlassian developer community).
//
// So the rules page is read where reading it is native: a trigger on
// Confluence page events runs in the Confluence installation, reads the
// page, validates it, and stores the result in Forge key-value storage,
// which the app's Jira and Confluence installations share (one
// installation ID across the required and optional apps). The Jira side
// then reads the stored result. A side benefit: an invalid rules page is
// detected the moment it is published, not when someone triages.

export const RULES_PAGE_TITLE = 'Sentriage Triage Rules';
export const RULES_STORAGE_KEY = 'sentriage-rules';

/**
 * Forge trigger handler for avi:confluence:created:page and
 * avi:confluence:updated:page. Ignores every page except the rules page.
 */
export async function onConfluencePageEvent(event) {
  const pageId = event?.content?.id;
  const title = event?.content?.title;
  if (!pageId || title !== RULES_PAGE_TITLE) return;
  await syncRulesPage(pageId);
}

/**
 * Reads one Confluence page, validates it as a rules page and stores the
 * outcome. Invalid pages are stored too (with their errors and no rows), so
 * the Jira side can say exactly why it fell back to the built-in rules
 * instead of silently using an older, valid version.
 */
export async function syncRulesPage(pageId) {
  const res = await api
    .asApp()
    .requestConfluence(route`/wiki/rest/api/content/${pageId}?expand=body.storage,version,space`);
  if (!res.ok) {
    console.warn('Rules page sync: reading the page failed', res.status);
    return;
  }
  const page = await res.json();
  const parsed = parseRulesPage(page.body?.storage?.value || '');
  const base = page._links?.base || '';
  const record = {
    page: {
      title: page.title,
      pageId: page.id,
      version: page.version?.number,
      space: page.space?.key,
      url: base && page._links?.webui ? `${base}${page._links.webui}` : null,
    },
    syncedAt: new Date().toISOString(),
    rows: parsed.rows,
    priorityMapping: parsed.priorityMapping,
    errors: parsed.errors,
  };
  await kvs.set(RULES_STORAGE_KEY, record);
  console.log(`Rules page synced: v${record.page.version}, ${parsed.errors.length === 0 ? `${parsed.rows.length} rows` : `${parsed.errors.length} errors`}`);
}

/** Returns the last stored rules record, or undefined if none was synced. */
export async function readSyncedRules() {
  return kvs.get(RULES_STORAGE_KEY);
}
