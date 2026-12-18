import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ConnectionStatus } from './connectionStatus';

const connectionRequest = vi.fn();
const setStatus = vi.fn();

vi.mock('./connectionStatus', () => ({
  connectionRequest: (...args: unknown[]) => connectionRequest(...args),
  useConnectionStatus: () => ({
    status: {
      ai: { baseUrl: 'https://provider.example/v1', model: 'gpt-test' },
      database: {
        host: 'db.example.com',
        port: 5432,
        database: 'steel',
        user: 'steel',
        sslMode: 'verify-full',
        customCa: false,
      },
    } satisfies ConnectionStatus,
    setStatus,
    error: '',
  }),
}));

import { Connections } from './Connections';

function parseBody(callIndex: number): Record<string, unknown> {
  return connectionRequest.mock.calls[callIndex][2] as Record<string, unknown>;
}

beforeEach(() => {
  connectionRequest.mockReset();
  connectionRequest.mockResolvedValue({});
  setStatus.mockReset();
});

afterEach(() => {
  cleanup();
});

it('omits blank apiKey/password and includes filled secrets for Test connection and Test and save', async () => {
  const { rerender } = render(<Connections section="ai" />);

  fireEvent.change(screen.getByLabelText('API key'), { target: { value: '   ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
  await waitFor(() => expect(connectionRequest).toHaveBeenCalled());
  expect(connectionRequest.mock.calls[0][0]).toBe('/ai');
  expect(connectionRequest.mock.calls[0][1]).toBe('POST');
  expect(parseBody(0)).not.toHaveProperty('apiKey');

  connectionRequest.mockClear();
  fireEvent.change(screen.getByLabelText('API key'), { target: { value: 'sk-live-provider' } });
  fireEvent.click(screen.getByRole('button', { name: 'Test and save' }));
  await waitFor(() => expect(connectionRequest).toHaveBeenCalled());
  expect(connectionRequest.mock.calls[0][0]).toBe('/ai');
  expect(connectionRequest.mock.calls[0][1]).toBe('PUT');
  expect(parseBody(0).apiKey).toBe('sk-live-provider');

  connectionRequest.mockClear();
  rerender(<Connections section="database" />);

  fireEvent.change(screen.getByLabelText('Password'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
  await waitFor(() => expect(connectionRequest).toHaveBeenCalled());
  expect(connectionRequest.mock.calls[0][0]).toBe('/database');
  expect(connectionRequest.mock.calls[0][1]).toBe('POST');
  expect(parseBody(0)).not.toHaveProperty('password');

  connectionRequest.mockClear();
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'db-secret' } });
  fireEvent.click(screen.getByRole('button', { name: 'Test and save' }));
  await waitFor(() => expect(connectionRequest).toHaveBeenCalled());
  expect(connectionRequest.mock.calls[0][0]).toBe('/database');
  expect(connectionRequest.mock.calls[0][1]).toBe('PUT');
  expect(parseBody(0).password).toBe('db-secret');
});
