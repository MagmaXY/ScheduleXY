import React from 'react';
import {
  Calendar,
  Clock,
  BookOpen,
  DoorOpen,
  Archive,
  Menu,
} from 'lucide-react';

export type TabKey = 'schedule' | 'calendar' | 'notes' | 'freerooms' | 'archive';

interface Props {
  currentTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
}

const TABS: { key: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'schedule', label: 'Расписание', icon: Clock },
  { key: 'calendar', label: 'Календарь', icon: Calendar },
  { key: 'notes', label: 'Заметки', icon: BookOpen },
  { key: 'freerooms', label: 'Кабинеты', icon: DoorOpen },
  { key: 'archive', label: 'Архив', icon: Archive },
];

export const NavigationBar: React.FC<Props> = ({ currentTab, onSelectTab }) => {
  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 bg-[var(--md-surface)] border-t border-[var(--md-border-light)] safe-bottom lg:hidden transition-colors">
      <div className="flex items-center justify-around h-20 max-w-lg mx-auto px-2 py-2">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isSelected = currentTab === tab.key;

          return (
            <button
              key={tab.key}
              onClick={() => onSelectTab(tab.key)}
              title={tab.label}
              className={`flex-1 flex flex-col items-center justify-center py-2 transition-all relative ${
                isSelected
                  ? 'text-[var(--nika-subject)] font-semibold'
                  : 'text-[var(--md-text-muted)] hover:text-[var(--md-text-secondary)]'
              }`}
            >
              <div
                className={`p-2.5 rounded-2xl transition-all ${
                  isSelected ? 'bg-[var(--md-surface-variant)] scale-110' : ''
                }`}
              >
                <Icon className="w-5.5 h-5.5" />
              </div>
            </button>
          );
        })}
      </div>
    </nav>
  );
};

export const NavigationRail: React.FC<Props> = ({ currentTab, onSelectTab }) => {
  const [expanded, setExpanded] = React.useState(false);

  return (
    <aside
      className={`hidden lg:flex flex-col ${
        expanded ? 'w-52 items-stretch px-3' : 'w-20 items-center'
      } bg-[var(--md-surface)] border-r border-[var(--md-border-light)] pb-10 shrink-0 transition-all duration-200`}
      style={{ paddingTop: 'max(0.625rem, var(--safe-area-top))' }}
    >
      {/* Top Menu Toggle aligned horizontally with Header logo */}
      <div className={`flex items-center h-[42px] mb-4 ${expanded ? 'px-1 gap-2.5' : 'justify-center'}`}>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          title={expanded ? 'Свернуть меню' : 'Развернуть меню'}
          className="w-11 h-11 rounded-2xl flex items-center justify-center text-[var(--md-text-secondary)] hover:text-[var(--md-text-primary)] hover:bg-[var(--md-surface-variant)]/60 transition-colors shrink-0"
        >
          <Menu className="w-5.5 h-5.5" />
        </button>
        {expanded && (
          <span className="font-bold text-sm text-[var(--md-text-primary)] tracking-tight truncate">
            ScheduleXY
          </span>
        )}
      </div>

      <div className={`flex flex-col gap-3 w-full ${expanded ? 'items-stretch' : 'items-center'}`}>
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isSelected = currentTab === tab.key;

          return (
            <button
              key={tab.key}
              onClick={() => onSelectTab(tab.key)}
              title={tab.label}
              className={`${
                expanded ? 'w-full px-3.5 justify-start gap-3' : 'w-12 justify-center'
              } h-12 rounded-2xl flex items-center transition-all ${
                isSelected
                  ? 'bg-[var(--md-surface-variant)] text-[var(--nika-subject)] font-semibold shadow-sm'
                  : 'text-[var(--md-text-muted)] hover:text-[var(--md-text-secondary)] hover:bg-[var(--md-surface-variant)]/50'
              }`}
            >
              <Icon className="w-5.5 h-5.5 shrink-0" />
              {expanded && (
                <span className="text-sm whitespace-nowrap truncate">{tab.label}</span>
              )}
            </button>
          );
        })}
      </div>
    </aside>
  );
};
