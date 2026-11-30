import { baseIconProps, type IconProps } from "./Icon";

// Lucide's "download". Means "saves a file", and only that.
export default function DownloadIcon(props: IconProps) {
  return (
    <svg {...baseIconProps(props)}>
      <path d="M12 15V3" />
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="m7 10 5 5 5-5" />
    </svg>
  );
}
