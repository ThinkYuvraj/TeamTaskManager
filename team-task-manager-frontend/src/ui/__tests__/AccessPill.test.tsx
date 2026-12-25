import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import AccessPill from '../AccessPill';

describe('AccessPill Component', () => {
  it('renders correctly for super_admin role', () => {
    render(<AccessPill role="super_admin" />);
    const pillElement = screen.getByText(/Access: Super Admin/i);
    expect(pillElement).toBeInTheDocument();
    expect(pillElement).toHaveClass('ttm-access-pill');
    expect(pillElement).toHaveClass('ttm-access-super_admin');
  });

  it('renders correctly for admin role', () => {
    render(<AccessPill role="admin" />);
    const pillElement = screen.getByText(/Access: Admin/i);
    expect(pillElement).toBeInTheDocument();
    expect(pillElement).toHaveClass('ttm-access-pill');
    expect(pillElement).toHaveClass('ttm-access-admin');
  });

  it('renders correctly for employee role', () => {
    render(<AccessPill role="employee" />);
    const pillElement = screen.getByText(/Access: Employee/i);
    expect(pillElement).toBeInTheDocument();
    expect(pillElement).toHaveClass('ttm-access-pill');
    expect(pillElement).toHaveClass('ttm-access-employee');
  });
});
