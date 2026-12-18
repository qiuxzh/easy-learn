import { memo, type ComponentType, type ReactElement } from 'react';
import { ChatPage } from '@/pages/ChatPage';
import { LibraryPage } from '@/pages/Library';
import { Flashcard } from '@/pages/Flashcard';
import { QuestionBank } from '@/pages/QuestionBank';
import { Home } from '@/pages/Home';
import { PreviewPage } from '@/pages/PreviewPage';
import { CardBrowser } from '@/components/CardBrowser';
import { CardReview } from '@/components/CardReview';
import { TabActivityProvider } from '@/components/layout/TabActivityContext';
import { useTabsStore, type TabType } from '@/stores/tabs-store';

/** 各 Tab 内容组件统一接收实例 ID 和必要参数。 */
type TabContentProps = {
  tabId?: string;
  groupId?: string;
  resourceId?: string;
};

/** Tab 类型到内容组件的映射。 */
const TAB_COMPONENTS: Record<TabType, ComponentType<TabContentProps>> = {
  home: Home as ComponentType<TabContentProps>,
  chat: ChatPage as ComponentType<TabContentProps>,
  library: LibraryPage as ComponentType<TabContentProps>,
  'card-management': Flashcard as ComponentType<TabContentProps>,
  'card-browser': CardBrowser as ComponentType<TabContentProps>,
  'card-review': CardReview as ComponentType<TabContentProps>,
  'question-bank': QuestionBank as ComponentType<TabContentProps>,
  preview: PreviewPage as ComponentType<TabContentProps>,
};

/**
 * 渲染全部 Tab，切换时通过 hidden 保留组件内部状态。
 * 隐藏的 Tab 仍在文档里：任何 window 级监听和尺寸测量都要先问 useTabActive，不能把量到的 0 当成事实。
 */
export const TabContent = memo(function TabContent(): ReactElement {
  const tabs = useTabsStore(s => s.tabs);
  const activeTabId = useTabsStore(s => s.activeTabId);

  return (
    <>
      {tabs.map(tab => {
        const Component = TAB_COMPONENTS[tab.type];
        const active = tab.id === activeTabId;
        return (
          <div key={tab.id} className={`h-full w-full ${active ? '' : 'hidden'}`}>
            <TabActivityProvider active={active}>
              <Component
                tabId={tab.id}
                groupId={tab.params?.groupId}
                resourceId={tab.params?.resourceId}
              />
            </TabActivityProvider>
          </div>
        );
      })}
    </>
  );
});
