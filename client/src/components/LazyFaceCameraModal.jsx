import React, { lazy, Suspense } from 'react';

const FaceCameraModal = lazy(() => import('./FaceCameraModal').then((module) => ({
  default: module.FaceCameraModal
})));

export const LazyFaceCameraModal = (props) => {
  if (!props.isOpen) return null;

  return (
    <Suspense fallback={(
      <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/60 p-4">
        <div className="rounded-2xl bg-white px-5 py-4 text-sm font-semibold text-slate-700 dark:bg-slate-900 dark:text-slate-200" role="status">
          Loading secure face verification…
        </div>
      </div>
    )}>
      <FaceCameraModal {...props} />
    </Suspense>
  );
};
