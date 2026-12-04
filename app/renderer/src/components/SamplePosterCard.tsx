import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";

export type Sample = {
  title: string;
  year: string;
  accent: string;
};

export function SamplePosterCard(props: {
  sample: Sample;
  small?: boolean;
}) {
  const { sample, small = false } = props;
  const { uiLanguage } = useUiPreferences();
  const className = small ? "sample-poster small" : "sample-poster";

  return (
    <div className={className} style={{ background: sample.accent }}>
      <div className="sample-poster-shade" />
      <div className="sample-poster-content">
        <span>{t("sample.featured", uiLanguage)}</span>
        <strong>{sample.title}</strong>
        <small>{sample.year}</small>
      </div>
    </div>
  );
}
