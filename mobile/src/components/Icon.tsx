import Svg, { Circle, Path, Rect } from 'react-native-svg';

/** Line icons from the web app (24x24, round caps). */
export type IconName =
  | 'pin' | 'list' | 'heart' | 'gear' | 'search' | 'tune' | 'sparkle' | 'locate' | 'back' | 'chev' | 'phone' | 'map'
  | 'close' | 'send' | 'check' | 'user' | 'star'
  | 'glasses' | 'globe' | 'moon' | 'telegram' | 'whatsapp' | 'info' | 'shield' | 'doc'
  | 'canteen' | 'fastfood' | 'cafe' | 'bakery' | 'grocery' | 'coffee' | 'box';

interface Props {
  name: IconName;
  size?: number;
  color: string;
  stroke?: number;
  /** fill the shape (heart when saved, sparkle) */
  fill?: string;
}

export function Icon({ name, size = 22, color, stroke = 2, fill = 'none' }: Props) {
  const p = { stroke: color, strokeWidth: stroke, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {paths(name, p)}
    </Svg>
  );
}

type P = { stroke: string; strokeWidth: number; strokeLinecap: 'round'; strokeLinejoin: 'round'; fill: string };

function paths(name: IconName, p: P) {
  switch (name) {
    case 'pin':
      return (
        <>
          <Path {...p} d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" />
          <Circle {...p} fill="none" cx="12" cy="10" r="2.5" />
        </>
      );
    case 'list':
      return <Path {...p} d="M8 6h12M8 12h12M8 18h12M4 6h0M4 12h0M4 18h0" />;
    case 'heart':
      return <Path {...p} d="M12 20s-8-4.6-8-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.8C20 15.4 12 20 12 20z" />;
    case 'gear':
      return (
        <>
          <Path
            {...p}
            d="M10.14 5.05L10.33 2.55L13.67 2.55L13.86 5.05A7.2 7.2 0 0 1 15.6 5.76L17.51 4.14L19.86 6.49L18.24 8.4A7.2 7.2 0 0 1 18.95 10.14L21.45 10.33L21.45 13.67L18.95 13.86A7.2 7.2 0 0 1 18.24 15.6L19.86 17.51L17.51 19.86L15.6 18.24A7.2 7.2 0 0 1 13.86 18.95L13.67 21.45L10.33 21.45L10.14 18.95A7.2 7.2 0 0 1 8.4 18.24L6.49 19.86L4.14 17.51L5.76 15.6A7.2 7.2 0 0 1 5.05 13.86L2.55 13.67L2.55 10.33L5.05 10.14A7.2 7.2 0 0 1 5.76 8.4L4.14 6.49L6.49 4.14L8.4 5.76A7.2 7.2 0 0 1 10.14 5.05Z"
          />
          <Circle {...p} cx="12" cy="12" r="3" />
        </>
      );
    case 'search':
      return (
        <>
          <Circle {...p} cx="11" cy="11" r="7" />
          <Path {...p} d="m20 20-3.5-3.5" />
        </>
      );
    case 'tune':
      return (
        <>
          <Path {...p} d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" />
          <Circle {...p} cx="16" cy="6" r="2" />
          <Circle {...p} cx="10" cy="12" r="2" />
          <Circle {...p} cx="18" cy="18" r="2" />
        </>
      );
    case 'sparkle':
      return (
        <>
          <Path {...p} d="M12 3.5l1.7 4.8 4.8 1.7-4.8 1.7L12 16.5l-1.7-4.8L5.5 10l4.8-1.7z" />
          <Path {...p} d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" />
        </>
      );
    case 'locate':
      return (
        <>
          <Circle {...p} cx="12" cy="12" r="7" />
          <Circle {...p} cx="12" cy="12" r="2.2" />
          <Path {...p} d="M12 2v3M12 19v3M2 12h3M19 12h3" />
        </>
      );
    case 'back':
      return <Path {...p} d="m15 18-6-6 6-6" />;
    case 'chev':
      return <Path {...p} d="m9 18 6-6-6-6" />;
    case 'phone':
      return <Path {...p} d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />;
    case 'map':
      return <Path {...p} d="M9 4 3.5 6.2v13.3L9 17.3l6 2.7 5.5-2.2V4.5L15 6.7 9 4zM9 4v13.3M15 6.7V20" />;
    case 'close':
      return <Path {...p} d="M6 6l12 12M18 6 6 18" />;
    case 'send':
      return <Path {...p} d="M5 12h14M13 6l6 6-6 6" />;
    case 'check':
      return <Path {...p} d="m5 12.5 4.5 4.5L19 7.5" />;
    case 'user':
      return (
        <>
          <Circle {...p} cx="12" cy="8" r="4" />
          <Path {...p} d="M4 21a8 8 0 0 1 16 0" />
        </>
      );
    case 'star':
      return <Path {...p} d="m12 2 3 6.6 7 .8-5.2 4.8 1.5 7-6.3-3.6L5.7 21.2l1.5-7L2 9.4l7-.8z" />;
    case 'glasses':
      return (
        <>
          <Circle {...p} cx="6.5" cy="14.5" r="3.6" />
          <Circle {...p} cx="17.5" cy="14.5" r="3.6" />
          <Path {...p} d="M10.1 14.2c1.2-.9 2.6-.9 3.8 0M2.9 14.2 4.6 8M21.1 14.2 19.4 8" />
        </>
      );
    case 'globe':
      return (
        <>
          <Circle {...p} cx="12" cy="12" r="9" />
          <Path {...p} d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" />
        </>
      );
    case 'moon':
      return <Path {...p} d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />;
    case 'telegram':
      return <Path {...p} d="M21 4 3 11l6 2.5M21 4l-3 16-9-6.5M21 4 9 13.5V19l3-3.2" />;
    case 'whatsapp':
      return (
        <>
          <Path {...p} d="M4 20l1.3-4A8 8 0 1 1 8.5 19z" />
          <Path {...p} d="M9 9.5c.3 2 2.5 4.3 5 5l1.2-1.3-1.8-1-1 .8c-1-.4-2-1.4-2.4-2.4l.8-1-1-1.8z" />
        </>
      );
    case 'info':
      return (
        <>
          <Circle {...p} cx="12" cy="12" r="9" />
          <Path {...p} d="M12 11v6M12 7.5v.5" />
        </>
      );
    case 'shield':
      return <Path {...p} d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6z" />;
    case 'doc':
      return <Path {...p} d="M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5" />;
    case 'canteen':
      return <Path {...p} d="M4 12h16a8 8 0 0 1-16 0zM9 4c0 2 2 2 2 4M14 4c0 2 2 2 2 4" />;
    case 'fastfood':
      return <Path {...p} d="M4 11c0-3.9 3.6-6 8-6s8 2.1 8 6zM3 14.5h18M5 17.5h14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z" />;
    case 'cafe':
      return <Path {...p} d="M7 3v7a2 2 0 0 0 2 2v9M5 3v5M9 3v5M17 3c-2 0-3 3-3 7h3v11" />;
    case 'bakery':
      return <Path {...p} d="M5 11a7 5 0 0 1 14 0v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1zM9 11v4M12 10v5M15 11v4" />;
    case 'grocery':
      return <Path {...p} d="M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2" />;
    case 'coffee':
      return <Path {...p} d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3M12 3v3" />;
    case 'box':
      return (
        <>
          <Path {...p} d="M4 10h16v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" />
          <Rect {...p} x="3" y="7" width="18" height="3" />
          <Path {...p} d="M12 7v13M12 7c-2-4-6-3-5 0M12 7c2-4 6-3 5 0" />
        </>
      );
  }
}

export const CATEGORY_ICONS = ['canteen', 'fastfood', 'cafe', 'bakery', 'grocery', 'coffee'] as const;
