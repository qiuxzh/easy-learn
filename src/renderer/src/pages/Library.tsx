import { memo, useEffect, useState } from 'react';
import { LibraryBrowser } from '@/components/LibraryBrowser';
import { LibrarySidebar, type LibrarySidebarSection } from '@/components/LibrarySidebar';
import { ProcessingStatusPage } from '@/components/processing-status/ProcessingStatusPage';
import { useLibraryStore } from '@/stores/library-store';
import {
  readLibraryUiPreferences,
  writeLibraryUiPreferences,
} from '@/utils/library-ui-preferences';

/** 资料库页面：左侧导航与右侧内容区分别作为小圆角卡片排布。 */
export const LibraryPage = memo(function LibraryPage() {
  const load = useLibraryStore(s => s.load);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => readLibraryUiPreferences().sidebarCollapsed
  );
  const [section, setSection] = useState<LibrarySidebarSection>('library');

  useEffect(() => {
    void load();
  }, [load]);

  function toggleSidebar(): void {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    writeLibraryUiPreferences({ sidebarCollapsed: next });
  }

  return (
    <div className="flex h-full min-h-0 min-w-0 gap-1 bg-accent p-1">
      {!sidebarCollapsed && <LibrarySidebar section={section} onSelectSection={setSection} />}
      {section === 'processing-status' ? (
        <ProcessingStatusPage sidebarOpen={!sidebarCollapsed} onToggleSidebar={toggleSidebar} />
      ) : (
        <LibraryBrowser sidebarOpen={!sidebarCollapsed} onToggleSidebar={toggleSidebar} />
      )}
    </div>
  );
});
