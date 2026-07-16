import { LibraryProvider, useLibrary } from "./features/library/libraryStore";
import { LibraryScreen } from "./features/library/LibraryScreen";
import { PatchEditorScreen } from "./features/editor/PatchEditorScreen";

function AppScreens() {
  const { state } = useLibrary();
  if (state.editingSlot != null) {
    return <PatchEditorScreen slotIndex={state.editingSlot} />;
  }
  return <LibraryScreen />;
}

function App() {
  return (
    <LibraryProvider>
      <AppScreens />
    </LibraryProvider>
  );
}

export default App;
