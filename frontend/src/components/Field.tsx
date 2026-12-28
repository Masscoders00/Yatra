import { useId, type InputHTMLAttributes } from 'react';

export function Field({ label, hint, ...props }: { label: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const hintId = useId();
  return (
    <div>
      <label className="block">
        <span className="mb-1 block text-sm font-medium text-stone-700">{label}</span>
        <input
          aria-describedby={hint ? hintId : undefined}
          {...props}
          className="w-full rounded border border-stone-300 bg-white px-3 py-2 focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
        />
      </label>
      {hint && <span id={hintId} className="mt-1 block text-xs text-stone-500">{hint}</span>}
    </div>
  );
}
