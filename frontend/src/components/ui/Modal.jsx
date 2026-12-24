import React from 'react';
import { cn } from './Card';
import { Button } from './Button';
import { X } from 'lucide-react';

export function Modal({ isOpen, onClose, title, children, maxWidthClass = 'max-w-lg' }) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className={cn('bg-card w-full rounded-xl border border-border shadow-lg flex flex-col max-h-[90vh]', maxWidthClass)}>
        <div className="flex items-center justify-between p-6 border-b border-border">
          <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
          <Button variant="ghost" size="icon" onClick={onClose}>
            <X size={20} />
          </Button>
        </div>
        <div className="p-6 overflow-y-auto flex-1">
          {children}
        </div>
      </div>
    </div>
  );
}
