// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminAccess } from './AdminAccess';

const mocks = vi.hoisted(() => ({ role: undefined as string | undefined }));
vi.mock('@clerk/react', () => ({
  useUser: () => ({ user: { id: 'user_123', publicMetadata: { role: mocks.role } } }),
}));

afterEach(cleanup);

describe('AdminAccess', () => {
  it('gives someone without the role their ID and the setting to ask for', () => {
    mocks.role = undefined;
    render(<AdminAccess />);

    expect(screen.getByText('user_123')).toBeTruthy();
    expect(screen.getByText('{ "role": "admin" }')).toBeTruthy();
  });

  it('only confirms the role to an administrator', () => {
    mocks.role = 'admin';
    render(<AdminAccess />);

    expect(screen.getByText(/You are an administrator/)).toBeTruthy();
    expect(screen.queryByText('user_123')).toBeNull();
  });
});
