import { Contrast, Monitor, Moon, Sun } from 'lucide-react';
import { THEMES, type ThemeChoice } from '../theme';
import { useTheme } from '../theme-provider';
import { Button } from './button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from './dropdown-menu';

const LABELS: Record<ThemeChoice, string> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
  contrast: 'High contrast',
};

const ICONS = { light: Sun, dark: Moon, contrast: Contrast, system: Monitor } as const;

export type ThemeMenuLabels = Record<ThemeChoice, string> & { title: string };

/** A button that opens the theme choices; `labels` translates it. */
export function ThemeMenu({ labels }: { labels?: ThemeMenuLabels } = {}) {
  const { choice, theme, setChoice } = useTheme();
  const words = labels ?? { ...LABELS, title: 'Theme' };
  const Icon = ICONS[theme];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`${words.title}: ${words[choice]}`}>
          <Icon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>{words.title}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={choice}
          onValueChange={(value) => setChoice(value as ThemeChoice)}
        >
          {THEMES.map((option) => (
            <DropdownMenuRadioItem key={option} value={option}>
              {words[option]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
