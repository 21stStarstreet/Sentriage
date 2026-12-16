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
  // Confluence REST v2 (/wiki/api/v2/pages): the v1 content endpoints are
  // deprecated and answer 410 Gone for this app.
  const res = await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=storage`);
  if (!res.ok) {
    console.warn('Rules page sync: reading the page failed', res.status);
    return;
  }
  const page = await res.json();
  const parsed = parseRulesPage(page.body?.storage?.value || '');
  const record = {
    page: pageInfoFromV2(page, page._links?.base),
    syncedAt: new Date().toISOString(),
    rows: parsed.rows,
    priorityMapping: parsed.priorityMapping,
    errors: parsed.errors,
  };
  await kvs.set(RULES_STORAGE_KEY, record);
  console.log(`Rules page synced: v${record.page.version}, ${parsed.errors.length === 0 ? `${parsed.rows.length} rows` : `${parsed.errors.length} errors`}`);
}

/**
 * Normalises a Confluence REST v2 page object into the page info Sentriage
 * shows next to every result. v2 identifies spaces by numeric ID rather
 * than key, and returns the site base URL in the response's _links.
 */
export function pageInfoFromV2(page, base) {
  const webui = page._links?.webui;
  return {
    title: page.title,
    pageId: page.id,
    version: page.version?.number,
    spaceId: page.spaceId,
    url: base && webui ? `${base}${webui}` : null,
  };
}

/** Returns the last stored rules record, or undefined if none was synced. */
export async function readSyncedRules() {
  return kvs.get(RULES_STORAGE_KEY);
}
