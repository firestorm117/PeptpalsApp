import type { Api, DB, LoginResult, PhotoUpload, SaveItem, SaveResult } from './types';
import { demoApi } from './demo/demoApi';

/** Apps Script web app URL, set in Netlify (Site configuration, Environment variables) or .env.local */
const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.trim();

export const isDemo = !API_URL;

/**
 * Every call is a POST with a text/plain body. Apps Script cannot answer CORS
 * preflight requests, and text/plain keeps the request "simple" so no preflight is sent.
 */
async function rpc<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_URL as string, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, ...payload }),
      redirect: 'follow'
    });
  } catch {
    throw new Error('No connection to the server. Check your internet.');
  }
  if (!res.ok) throw new Error(`The server had a problem (code ${res.status}). Try again in a minute.`);
  let body: { ok: boolean; result?: T; error?: string };
  try {
    body = (await res.json()) as { ok: boolean; result?: T; error?: string };
  } catch {
    throw new Error('The server sent a reply the site could not read. Try again in a minute.');
  }
  if (!body.ok) throw new Error(body.error || 'The server refused the change without saying why.');
  return body.result as T;
}

const liveApi: Api = {
  getAll: token => rpc<DB>('getAll', { token }),
  login: password => rpc<LoginResult>('login', { password }),
  logout: token => rpc<DB>('logout', { token }),
  saveMany: (token, items: SaveItem[]) => rpc<SaveResult>('saveMany', { token, items }),
  uploadPhoto: (token, photo: PhotoUpload) => rpc<SaveResult>('uploadPhoto', { token, photo }),
  setPrimaryPhoto: (token, photoId: string) => rpc<SaveResult>('setPrimaryPhoto', { token, photoId })
};

export const api: Api = isDemo ? demoApi : liveApi;

/** The reason a save failed, in words a volunteer can act on. */
export const reasonOf = (e: unknown) => (e instanceof Error && e.message ? e.message.replace(/^(AUTH|GONE):\s*/, '') : 'Something unexpected went wrong.');

/** Throw this to show its message to the volunteer instead of a generic one. */
export class UserError extends Error {}

export const isAuthError = (e: unknown) => e instanceof Error && e.message.startsWith('AUTH');

/** The record was deleted in the Sheet after the page loaded. */
export const isGoneError = (e: unknown) => e instanceof Error && e.message.startsWith('GONE');
