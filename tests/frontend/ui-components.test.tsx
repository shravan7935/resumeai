// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Button } from '../../src/components/ui/Button';
import { Badge } from '../../src/components/ui/Badge';
import { ProgressBar } from '../../src/components/ui/ProgressBar';
import { Modal } from '../../src/components/ui/Modal';
import { Avatar } from '../../src/components/ui/Avatar';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../src/components/ui/Card';

describe('Frontend UI Component Library', () => {
  describe('Button Component', () => {
    it('renders with children and handles click events', () => {
      const handleClick = vi.fn();
      render(<Button onClick={handleClick}>Click Me</Button>);

      const button = screen.getByRole('button', { name: /click me/i });
      expect(button).toBeInTheDocument();

      fireEvent.click(button);
      expect(handleClick).toHaveBeenCalledTimes(1);
    });

    it('disables button when disabled prop is true', () => {
      const handleClick = vi.fn();
      render(<Button disabled onClick={handleClick}>Disabled Action</Button>);

      const button = screen.getByRole('button', { name: /disabled action/i });
      expect(button).toBeDisabled();

      fireEvent.click(button);
      expect(handleClick).not.toHaveBeenCalled();
    });

    it('shows loading indicator when isLoading is true', () => {
      render(<Button isLoading>Submitting</Button>);
      const button = screen.getByRole('button');
      expect(button).toBeDisabled();
    });
  });

  describe('Badge Component', () => {
    it('renders text and applies appropriate variant styles', () => {
      const { rerender } = render(<Badge variant="success">Active</Badge>);
      expect(screen.getByText('Active')).toBeInTheDocument();

      rerender(<Badge variant="danger">High Priority</Badge>);
      expect(screen.getByText('High Priority')).toBeInTheDocument();
    });
  });

  describe('ProgressBar Component', () => {
    it('renders progress bar with label and percentage', () => {
      render(<ProgressBar value={75} max={100} label="Completion Rate" showValue />);
      expect(screen.getByText('Completion Rate')).toBeInTheDocument();
      expect(screen.getByText('75%')).toBeInTheDocument();
    });

    it('clamps percentage between 0 and 100', () => {
      const { rerender } = render(<ProgressBar value={150} max={100} showValue />);
      expect(screen.getByText('100%')).toBeInTheDocument();

      rerender(<ProgressBar value={-10} max={100} showValue />);
      expect(screen.getByText('0%')).toBeInTheDocument();
    });
  });

  describe('Modal Component', () => {
    it('renders modal contents when isOpen is true', () => {
      const handleClose = vi.fn();
      render(
        <Modal isOpen={true} onClose={handleClose} title="Test Modal">
          <p>Modal body content</p>
        </Modal>
      );

      expect(screen.getByText('Test Modal')).toBeInTheDocument();
      expect(screen.getByText('Modal body content')).toBeInTheDocument();
    });

    it('does not render content when isOpen is false', () => {
      render(
        <Modal isOpen={false} onClose={vi.fn()} title="Hidden Modal">
          <p>Should not see this</p>
        </Modal>
      );

      expect(screen.queryByText('Hidden Modal')).not.toBeInTheDocument();
      expect(screen.queryByText('Should not see this')).not.toBeInTheDocument();
    });

    it('calls onClose when close button is clicked', () => {
      const handleClose = vi.fn();
      render(
        <Modal isOpen={true} onClose={handleClose} title="Closeable Modal">
          <p>Content</p>
        </Modal>
      );

      const closeBtn = screen.getByRole('button', { name: /close/i });
      fireEvent.click(closeBtn);
      expect(handleClose).toHaveBeenCalledTimes(1);
    });
  });

  describe('Avatar Component', () => {
    it('displays user initials when photoURL is not provided', () => {
      render(<Avatar initials="JD" alt="Jane Doe" />);
      expect(screen.getByText('JD')).toBeInTheDocument();
    });

    it('renders image element when photoURL is provided', () => {
      render(<Avatar alt="Jane Doe" src="https://example.com/avatar.jpg" />);
      const img = screen.getByRole('img', { name: /jane doe/i });
      expect(img).toHaveAttribute('src', 'https://example.com/avatar.jpg');
    });
  });

  describe('Card Component Family', () => {
    it('renders structured card container with header, title, and content', () => {
      render(
        <Card>
          <CardHeader>
            <CardTitle>Resume Analysis</CardTitle>
            <CardDescription>Comprehensive ATS breakdown</CardDescription>
          </CardHeader>
          <CardContent>
            <p>Score: 88/100</p>
          </CardContent>
        </Card>
      );

      expect(screen.getByText('Resume Analysis')).toBeInTheDocument();
      expect(screen.getByText('Comprehensive ATS breakdown')).toBeInTheDocument();
      expect(screen.getByText('Score: 88/100')).toBeInTheDocument();
    });
  });
});
