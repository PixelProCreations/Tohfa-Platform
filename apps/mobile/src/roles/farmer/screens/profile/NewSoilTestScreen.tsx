import React from 'react';
import { UploadNewSoilTestScreen } from '../farm/soil/UploadNewSoilTestScreen';

export interface NewSoilTestScreenProps {
  farmId?: string | undefined;
  onNavigateBack: () => void;
  onSave?: () => void;
  /** Called with the farm chosen in the form (see UploadNewSoilTestScreen). */
  onNavigateToFieldContext?: (farmId: string) => void;
}

export function NewSoilTestScreen({
  farmId = '',
  onNavigateBack,
  onSave,
  onNavigateToFieldContext,
}: NewSoilTestScreenProps): React.JSX.Element {
  return (
    <UploadNewSoilTestScreen
      farmId={farmId}
      onBack={onNavigateBack}
      onSave={onSave || onNavigateBack}
      onNavigateToFieldContext={onNavigateToFieldContext}
    />
  );
}
