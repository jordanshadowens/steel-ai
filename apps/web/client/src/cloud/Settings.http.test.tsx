import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { acceptCookieAccount, configureRuntime, endAccount } from '../auth/session';
import { Settings } from './Settings';

const endpoint = '/cloud-runtime/api/connections';
const origin = 'https://service.example.test';
const probePath = '/health?detail=basic';
const bearerToken = 'test-write-only-token';
const existingConnections = {ai: null, database: null};

function connectionServer(catalog?: string[]) {
  let http: {origin: string; probePath: string} | null = null;
  const fetchMock = vi.fn(async (_url: string, request: RequestInit) => {
    if (request.method === 'GET') {
      return Response.json({...existingConnections, ...(catalog ? {httpOrigins: catalog, http} : {})});
    }
    if (request.method === 'PUT') http = {origin, probePath};
    if (request.method === 'DELETE') http = null;
    return Response.json({ok: true});
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  window.history.replaceState(null, '', '/app/#/settings?section=http');
  configureRuntime({mode: 'account', authMethod: 'cloud-session',
    firebase: {apiKey: 'public-fixture', projectId: 'fixture', authDomain: 'fixture.firebaseapp.com'},
  });
  acceptCookieAccount({sessionRef: 'http-test', uid: 'test-user', expiresAt: Date.now() + 60_000});
});

afterEach(() => {
  cleanup();
  endAccount();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

it.each([undefined, []])('keeps the direct HTTPS section hidden on a host without approved origins (%j)', async (catalog) => {
  const fetchMock = connectionServer(catalog);
  render(<Settings />);

  await screen.findByText('No AI provider configured');
  expect(screen.queryByRole('link', {name: 'HTTPS service'})).toBeNull();
  expect(screen.queryByRole('heading', {name: 'HTTPS service'})).toBeNull();
  expect(screen.queryByLabelText('Bearer token')).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('validates the advertised origin, relative probe path, and bearer token before sending a request', async () => {
  const fetchMock = connectionServer([origin]);
  render(<Settings />);

  const originField = await screen.findByLabelText('HTTPS origin') as HTMLSelectElement;
  expect(screen.getByRole('link', {name: 'HTTPS service'}).getAttribute('aria-current')).toBe('page');
  expect(screen.getByRole('option', {name: origin}).getAttribute('value')).toBe(origin);
  const unapproved = new Option('Unapproved', 'https://unapproved.example.test');
  originField.add(unapproved);
  fireEvent.change(originField, {target: {value: unapproved.value}});
  const pathField = screen.getByLabelText('Probe path');
  const tokenField = screen.getByLabelText('Bearer token');
  const test = screen.getByRole('button', {name: 'Test connection'});
  fireEvent.change(pathField, {target: {value: probePath}});
  fireEvent.change(tokenField, {target: {value: bearerToken}});
  fireEvent.click(test);
  expect((await screen.findByRole('alert')).textContent).toBe('Select an approved HTTPS origin.');

  fireEvent.change(originField, {target: {value: origin}});
  fireEvent.change(pathField, {target: {value: '//other.example.test/health'}});
  fireEvent.click(test);
  expect((await screen.findByRole('alert')).textContent).toContain('Enter a probe path on the selected HTTPS service');

  fireEvent.change(pathField, {target: {value: probePath}});
  fireEvent.change(tokenField, {target: {value: 'Bearer includes-whitespace'}});
  fireEvent.click(test);
  expect((await screen.findByRole('alert')).textContent).toBe('Enter a valid bearer token.');
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('tests, saves and disconnects through the authenticated connection API with a write-only token', async () => {
  const fetchMock = connectionServer([origin]);
  const {unmount} = render(<Settings />);

  const originField = await screen.findByLabelText('HTTPS origin');
  const tokenField = screen.getByLabelText('Bearer token');
  fireEvent.change(originField, {target: {value: origin}});
  fireEvent.change(screen.getByLabelText('Probe path'), {target: {value: probePath}});
  fireEvent.change(tokenField, {target: {value: bearerToken}});
  expect(tokenField.getAttribute('type')).toBe('password');

  const request = {credentials: 'same-origin', headers: {'X-Steel-CSRF': '1', 'Content-Type': 'application/json'},
    body: JSON.stringify({origin, probePath, bearerToken})};
  fireEvent.click(screen.getByRole('button', {name: 'Test connection'}));
  expect((await screen.findByRole('status')).textContent).toBe('Connection test passed.');
  expect(fetchMock).toHaveBeenNthCalledWith(2, endpoint + '/http', expect.objectContaining({...request, method: 'POST'}));
  expect(screen.getByText('No HTTPS service configured')).toBeTruthy();
  expect(screen.queryByRole('button', {name: 'Disconnect'})).toBeNull();

  fireEvent.click(screen.getByRole('button', {name: 'Test and save'}));
  expect(await screen.findByText(origin + probePath)).toBeTruthy();
  expect(fetchMock).toHaveBeenNthCalledWith(3, endpoint + '/http', expect.objectContaining({...request, method: 'PUT'}));
  expect((screen.getByLabelText('Bearer token') as HTMLInputElement).value).toBe('');
  expect(screen.queryByText(bearerToken)).toBeNull();

  unmount();
  render(<Settings />);
  await screen.findByText(origin + probePath);
  expect((screen.getByLabelText('HTTPS origin') as HTMLSelectElement).value).toBe(origin);
  expect((screen.getByLabelText('Probe path') as HTMLInputElement).value).toBe(probePath);
  expect((screen.getByLabelText('Bearer token') as HTMLInputElement).value).toBe('');
  fireEvent.click(screen.getByRole('button', {name: 'Disconnect'}));
  expect(await screen.findByText('No HTTPS service configured')).toBeTruthy();
  expect(fetchMock).toHaveBeenCalledWith(endpoint + '/http', expect.objectContaining({
    method: 'DELETE', credentials: 'same-origin', headers: {'X-Steel-CSRF': '1'}, body: undefined,
  }));
  expect(screen.queryByRole('button', {name: 'Disconnect'})).toBeNull();
  expect((screen.getByLabelText('Probe path') as HTMLInputElement).value).toBe('');
});
