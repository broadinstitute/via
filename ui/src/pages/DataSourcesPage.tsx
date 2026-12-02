import DataSourcesPanel from "../components/settings/DataSourcesPanel";
import UnrecognizedSourcesBanner from "../components/UnrecognizedSourcesBanner";
import SettingsPage from "./SettingsPage";

export default function DataSourcesPage() {
  return (
    <SettingsPage title="Sources" banner={<UnrecognizedSourcesBanner />}>
      <DataSourcesPanel />
    </SettingsPage>
  );
}
