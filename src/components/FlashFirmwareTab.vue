<template>
  <v-alert type="warning" variant="tonal" border="start" class="mb-4 advanced-warning" density="comfortable">
    {{ espstubTrial ? t('flashFirmware.backup.inspectionHint') : t('flashFirmware.warning') }}
  </v-alert>
  <v-alert v-if="espstubTrial && !canProgram" type="info" variant="tonal" density="comfortable" class="mb-4">
    {{ t(chipName === 'ESP8266' ? 'flashFirmware.programming.readOnly8266' : 'flashFirmware.programming.unsupported') }}
  </v-alert>
  <div class="d-flex flex-wrap align-center justify-space-between mb-3 ga-2">
    <v-switch v-model="advanced" :label="t('backupUx.advanced')" color="primary" density="compact" hide-details />
    <v-menu v-if="recentDownloads.length" :close-on-content-click="false" max-width="440">
      <template #activator="{ props: trigger }">
        <v-btn variant="text" prepend-icon="mdi-history" v-bind="trigger" data-testid="download-history">
          {{ t('backupUx.history') }} ({{ recentDownloads.length }})
        </v-btn>
      </template>
      <v-card max-height="380" class="overflow-y-auto">
        <v-card-text>
          <p class="text-medium-emphasis">{{ t('backupUx.metadata') }}</p>
          <div v-for="(file, index) in recentDownloads" :key="index" class="mt-3 text-break">
            <strong>{{ file.name }}</strong>
            <div>{{ file.board }} · {{ file.size }} · {{ file.date }}</div>
          </div>
        </v-card-text>
        <v-card-actions><v-btn @click="emit('clear-downloads')">{{ t('sessionLog.actions.clear') }}</v-btn></v-card-actions>
      </v-card>
    </v-menu>
  </div>
  <v-card class="tools-card mb-6" variant="tonal" prepend-icon="mdi-archive-arrow-down" data-testid="tool-backup-card">
    <template v-slot:title>
      <span class="font-weight-black">{{ t('flashUx.backup') }}</span>
    </template>
    <v-card-text class="tools-card__body">

      <div v-if="espstubTrial" class="backup-scope backup-scope--full">
        <div>
          <strong>{{ t('flashUx.full') }}</strong>
          <p class="text-body-2 text-medium-emphasis">{{ t('flashUx.verified') }}</p>
        </div>
        <v-btn color="primary" :disabled="busy || maintenanceBusy" data-testid="tool-backup-full"
          prepend-icon="mdi-download" @click="emit('download-entire-flash')">
          {{ t('flashFirmware.backup.downloadEntireFlash') }}
        </v-btn>
      </div>
      <div v-if="partitionOptions.length" class="partition-tools">
        <div class="backup-scope">
          <span class="text-body-2 text-medium-emphasis">{{ t('flashUx.usedHint') }}</span>
          <v-btn color="primary" variant="tonal" :disabled="busy || maintenanceBusy"
            prepend-icon="mdi-content-save" @click="emit('download-used-flash')">
            {{ t('flashUx.used') }}
          </v-btn>
        </div>
        <v-divider />
        <div class="backup-scope">
          <span class="text-body-2 text-medium-emphasis">{{ t('flashUx.archiveHint') }}</span>
          <div class="tools-card__actions">
            <v-btn color="primary" variant="tonal" :disabled="busy || maintenanceBusy"
              data-testid="tool-backup-archive" prepend-icon="mdi-folder-zip-outline" @click="emit('download-archive')">
              {{ t('flashUx.archive') }}
            </v-btn>
            <v-btn color="primary" variant="text" :disabled="busy || maintenanceBusy"
              prepend-icon="mdi-select-group" @click="emit('download-all-partitions')">
              {{ t('flashFirmware.backup.downloadAllPartitions') }}
            </v-btn>
          </div>
        </div>
        <v-divider class="mb-1" />
        <v-select :model-value="selectedPartition" :items="partitionOptions" item-title="label" item-value="value"
          :label="t('flashFirmware.backup.partitionLabel')" density="comfortable" clearable :disabled="busy || maintenanceBusy"
          @update:model-value="value => emit('update:selectedPartition', value)">
          <template #item="{ props, item }">
            <v-list-item v-bind="props" class="partition-select__item">
              <template #prepend>
                <span class="partition-select__swatch" :style="{ backgroundColor: resolveSelectItemColor(item) }" />
              </template>
              <v-list-item-title>{{ resolveSelectItemLabel(item) }}</v-list-item-title>
            </v-list-item>
          </template>
          <template #selection="{ item }">
            <span v-if="item" class="partition-select__selection">
              <span class="partition-select__swatch" :style="{ backgroundColor: resolveSelectItemColor(item) }" />
              <span>{{ resolveSelectItemLabel(item) }}</span>
            </span>
          </template>
        </v-select>
        <div class="tools-card__actions partition-tools__actions">
          <v-btn color="primary" variant="tonal" :disabled="busy || maintenanceBusy || selectedPartition === null"
            @click="emit('download-partition')">
            <v-icon start>mdi-download-multiple</v-icon>
            {{ t('flashFirmware.backup.downloadSelectedPartition') }}
          </v-btn>
          <v-btn color="primary" variant="text" prepend-icon="mdi-file-compare" data-testid="compare-partition"
            :disabled="busy || maintenanceBusy || !comparisonTarget" @click="comparisonFile = null; comparisonOpen = true">
            {{ t('backupUx.compare') }}
          </v-btn>
          <v-dialog v-model="comparisonOpen" max-width="490">
            <v-card :title="t('backupUx.compare')">
              <v-card-text>
                <p class="mb-2">{{ comparisonTarget?.label }}</p>
                <p class="text-body-2 mb-4">{{ t('backupUx.readOnly', { size: comparisonTarget?.size }) }}</p>
                <v-file-input accept=".bin" data-testid="compare-file" :label="t('backupUx.image')"
                  :error-messages="comparisonFile && comparisonFile.size !== comparisonTarget?.size ? t('backupUx.size') : ''"
                  @update:model-value="file => comparisonFile = Array.isArray(file) ? file[0] ?? null : file ?? null" />
              </v-card-text>
              <v-card-actions>
                <v-btn @click="comparisonOpen = false">{{ t('dialogs.cancel') }}</v-btn>
                <v-btn color="primary" :disabled="busy || maintenanceBusy || !comparisonFile || comparisonFile.size !== comparisonTarget?.size"
                  @click="compare">{{ t('backupUx.compare') }}</v-btn>
              </v-card-actions>
            </v-card>
          </v-dialog>
        </div>
      </div>
      <v-divider v-if="partitionOptions.length" class="my-4" />
      <v-row v-show="advanced" density="comfortable">
        <v-col cols="12" md="6">
          <v-text-field :model-value="flashReadOffset" :label="t('flashFirmware.backup.startOffset')" placeholder="0x0" density="comfortable"
            :disabled="busy || maintenanceBusy" @update:model-value="value => emit('update:flashReadOffset', value)" />
        </v-col>
        <v-col cols="12" md="6">
          <v-text-field :model-value="flashReadLength" :label="t('flashFirmware.backup.lengthBytes')" placeholder="0x100000"
            density="comfortable" :disabled="busy || maintenanceBusy"
            @update:model-value="value => emit('update:flashReadLength', value)" />
        </v-col>
      </v-row>
      <div v-show="advanced" class="tools-card__actions">
        <v-btn color="primary" variant="tonal" :disabled="busy || maintenanceBusy" @click="emit('download-flash')">
          <v-icon start>mdi-download-box</v-icon>
          {{ t('flashFirmware.backup.downloadRegion') }}
        </v-btn>
      </div>
      <v-divider />
      <details class="erase-tools">
        <summary data-testid="tool-erase-toggle" class="text-error font-weight-medium">
          <v-icon start>mdi-alert-outline</v-icon>{{ t('flashUx.erase') }}
        </summary>
        <div class="tools-card__actions mt-3">
          <v-btn v-if="partitionOptions.length" color="error" variant="tonal"
            :disabled="flashWriteDisabled || selectedPartition === null"
            @click="emit('erase-flash', { mode: 'partition', partition: selectedPartition })">
            <v-icon start>mdi-delete-empty</v-icon>
            {{ t('flashFirmware.backup.eraseSelectedPartition') }}
          </v-btn>
          <v-btn v-show="advanced" color="error" variant="tonal" :disabled="flashWriteDisabled"
            @click="emit('erase-flash', { mode: 'region', offset: flashReadOffset, length: flashReadLength })">
            <v-icon start>mdi-select-remove</v-icon>
            {{ t('flashFirmware.backup.eraseRegion') }}
          </v-btn>
          <v-btn color="error" variant="outlined" :disabled="flashWriteDisabled"
            @click="emit('erase-flash', { mode: 'full' })">
            <v-icon start>mdi-delete-sweep</v-icon>
            {{ t('flashFirmware.backup.eraseEntireFlash') }}
          </v-btn>
        </div>
      </details>
      <v-alert v-if="flashReadStatus" :type="flashReadStatusType" variant="tonal" density="comfortable" border="start"
        class="mt-3">
        {{ flashReadStatus }}
      </v-alert>
    </v-card-text>
  </v-card>
  <v-card class="tools-card" variant="tonal" prepend-icon="mdi-lightning-bolt">
    <template v-slot:title>
      <span class="font-weight-black">{{ t('flashFirmware.firmware.title') }}</span>
    </template>
    <v-card-text class="tools-card__body">
      <v-row class="mb-2" density="comfortable">
        <v-col cols="12" :md="batch ? 12 : 8">
          <v-file-input :key="fileKey" :multiple="espstubTrial" data-testid="firmware-input" :label="t('flashFirmware.firmware.binaryLabel')" prepend-icon="mdi-file-upload" accept=".bin"
            density="comfortable" :disabled="flashWriteDisabled" :persistent-hint="espstubTrial"
            :hint="espstubTrial ? t('firmwareUx.multiple') : undefined"
            @update:model-value="value => emit('firmware-input', value)" />
        </v-col>
        <v-col v-if="!batch" cols="12" md="4">
          <v-text-field :model-value="flashOffset" :label="t('flashFirmware.firmware.flashOffset')" placeholder="0x0" density="comfortable"
            :disabled="flashWriteDisabled || restoring" @update:model-value="value => emit('update:flashOffset', value)"
            data-testid="flash-offset-input" />
        </v-col>
        <v-col v-if="!batch && !restoring && offsetPresets.length" cols="12" :md="espstubTrial ? 8 : 4">
          <v-select :model-value="selectedPreset" :items="offsetPresets" :label="t('flashFirmware.firmware.recommendedOffsets')" item-title="label"
            item-value="value" clearable density="comfortable" :disabled="flashWriteDisabled"
            data-testid="flash-preset-select"
            @update:model-value="value => handlePresetChange(value)">
            <template #item="{ props, item }">
              <v-list-item v-bind="props" class="partition-select__item">
                <template #prepend>
                  <span class="partition-select__swatch"
                    :style="{ backgroundColor: resolveSelectItemColor(item) }" />
                </template>
                <v-list-item-title>{{ resolveSelectItemLabel(item) }}</v-list-item-title>
              </v-list-item>
            </template>
            <template #selection="{ item }">
              <span v-if="item" class="partition-select__selection">
                <span class="partition-select__swatch" :style="{ backgroundColor: resolveSelectItemColor(item) }" />
                <span>{{ resolveSelectItemLabel(item) }}</span>
              </span>
            </template>
          </v-select>
        </v-col>
      </v-row>

      <FirmwarePreview v-if="firmwareRows.length && capacity" :rows="firmwareRows" :capacity="capacity"
        :flash-offset="flashOffset" :disabled="flashWriteDisabled" :erase-first="eraseFlash"
        :restoring="!!restoring" :partitions="partitionOptions" :issue="firmwareIssue" @offset="setOffset" />
      <v-checkbox v-if="!batch && !restoring" data-testid="flash-erase-first" :model-value="eraseFlash" :label="t('flashFirmware.firmware.eraseBeforeFlash')" density="comfortable" hide-details
        :disabled="flashWriteDisabled" @update:model-value="value => emit('update:eraseFlash', value === true)" />

      <p class="flash-tools__hint text-medium-emphasis">
        {{ t(batch ? 'firmwareUx.confirm' : espstubTrial ? 'flashFirmware.programming.hint' : 'flashFirmware.firmware.hint') }}
      </p>

      <v-btn data-testid="flash-program" color="primary" size="large" block class="mt-2" :disabled="!canFlash || flashWriteDisabled"
        @click="emit('flash')">
        <v-icon start>mdi-lightning-bolt</v-icon>
        {{ batch ? t('firmwareUx.program', { count: firmwareRows.length }) :
          t(restoring ? 'flashFirmware.programming.restore' : 'flashFirmware.firmware.flashButton') }}
      </v-btn>
      <v-alert v-if="programStatus" data-testid="program-status" :type="programStatusType" variant="tonal"
        density="comfortable" border="start" class="mt-3">
        {{ programStatus }}
      </v-alert>
    </v-card-text>
  </v-card>



  <v-card v-show="advanced" v-if="!espstubTrial || registerOptions.length" class="tools-card mt-6" variant="tonal" prepend-icon="mdi-chip" data-testid="tool-register-card">
    <template v-slot:title>
      <span class="font-weight-black">{{ t('flashFirmware.registerAccess.title') }}</span>
    </template>
    <v-card-text class="tools-card__body">
      <p v-if="espstubTrial" class="flash-tools__hint text-medium-emphasis">
        {{ t('flashFirmware.registerAccess.hint') }}
      </p>
      <v-autocomplete v-if="registerOptions.length" class="register-quick-select" :items="registerOptions"
        item-title="label" item-value="address" density="comfortable" variant="outlined" hide-details
        :label="t('flashFirmware.registerAccess.quickSelectLabel')" :model-value="selectedRegisterInfo?.address ?? null" :return-object="false" clearable
        :disabled="registerBusy" @update:model-value="value => emit('select-register', value)">
        <template #item="{ props, item }">
          <v-list-item v-bind="props" :subtitle="resolveSelectItemAddress(item)" />
        </template>
        <template #selection="{ item }">
          <span>{{ resolveSelectItemLabel(item) }}</span>
        </template>
      </v-autocomplete>
      <v-alert v-if="selectedRegisterInfo" type="info" variant="tonal" border="start" density="comfortable"
        class="register-info">
        <div class="register-info__title">{{ selectedRegisterInfo.label }}</div>
        <div class="register-info__address">{{ selectedRegisterInfo.address }}</div>
        <div v-if="espstubTrial" class="register-info__description">
          {{ allowedMask ? t('flashFirmware.registerAccess.allowedMask', { mask: allowedMask }) : t('flashFirmware.registerAccess.readOnly') }}
        </div>
        <div v-else class="register-info__description">{{ selectedRegisterInfo.description }}</div>
        <div class="register-info__link" v-if="selectedRegisterInfo.link">
          <a :href="selectedRegisterInfo.link" target="_blank" rel="noopener">{{ t('flashFirmware.registerAccess.referenceLink') }}</a>
        </div>
      </v-alert>
      <v-alert v-else-if="registerReference" type="info" variant="tonal" border="start" density="comfortable"
        class="register-info">
        <div v-if="espstubTrial">{{ t('flashFirmware.registerAccess.unsupported', { chip: chipName }) }}</div>
        <div v-else class="register-info__title">{{ registerReference.title }}</div>
        <div class="register-info__link">
          <a :href="registerReference.url" target="_blank" rel="noopener">{{ t('flashFirmware.registerAccess.technicalReferenceLink') }}</a>
        </div>
      </v-alert>
      <v-row density="comfortable">
        <v-col cols="12" :md="espstubTrial ? 4 : 6">
          <v-text-field :model-value="registerAddress" :label="t('flashFirmware.registerAccess.registerAddress')" :placeholder="espstubTrial ? registerPlaceholder : '0x60000000'"
            density="comfortable" :disabled="registerBusy" data-testid="register-address-input"
            @update:model-value="value => emit('update:registerAddress', value)" />
        </v-col>
        <v-col cols="12" :md="espstubTrial ? 4 : 6">
          <v-text-field :model-value="registerValue" :label="t('flashFirmware.registerAccess.valueLabel')" placeholder="0x0" density="comfortable"
            :disabled="registerValueDisabled" data-testid="register-value-input"
            @update:model-value="value => emit('update:registerValue', value)" />
        </v-col>
        <v-col v-if="espstubTrial" cols="12" md="4">
          <v-text-field :model-value="registerMask" :label="t('flashFirmware.registerAccess.maskLabel')" placeholder="0x0"
            density="comfortable" :disabled="registerValueDisabled" data-testid="register-mask-input"
            @update:model-value="value => emit('update:registerMask', value)" />
        </v-col>
      </v-row>
      <p v-if="espstubTrial && !protectedMode && allowedMask && !validRegisterTest" class="flash-tools__hint text-medium-emphasis">
        {{ t('flashFirmware.registerAccess.invalidTest', { mask: allowedMask }) }}
      </p>
      <div class="tools-card__actions">
        <v-btn color="primary" variant="tonal" :disabled="registerBusy || (espstubTrial && !selectedRegisterInfo)" @click="emit('read-register')"
          data-testid="register-read-btn">
          <v-icon start>mdi-eye</v-icon>
          {{ t('flashFirmware.registerAccess.readButton') }}
        </v-btn>
        <v-btn color="primary" variant="text" :disabled="protectedMode || registerBusy || (espstubTrial && !validRegisterTest)" @click="emit('write-register')"
          data-testid="register-write-btn">
          <v-icon start>mdi-pencil</v-icon>
          {{ t(espstubTrial ? 'flashFirmware.registerAccess.testButton' : 'flashFirmware.registerAccess.writeButton') }}
        </v-btn>
      </div>
      <v-alert v-if="registerStatus" :type="registerStatusType" variant="tonal" density="comfortable" border="start"
        class="mt-3">
        {{ registerStatus }}
      </v-alert>
      <v-alert v-else-if="registerReadResult" type="info" variant="tonal" density="comfortable" border="start"
        class="mt-3">
        {{ t('flashFirmware.registerAccess.lastReadValue') }} <code>{{ registerReadResult }}</code>
      </v-alert>
    </v-card-text>
  </v-card>
  <v-card v-show="advanced" class="tools-card mt-6" variant="tonal" prepend-icon="mdi-shield-check-outline"
    data-testid="tool-integrity-card">
    <template v-slot:title>
      <span class="font-weight-black">{{ t('flashFirmware.integrity.title') }}</span>
    </template>
    <v-card-text class="tools-card__body">
      <v-select v-if="partitionOptions.length" class="integrity-select" :items="partitionOptions" item-title="label"
        item-value="value" variant="outlined" density="comfortable" clearable
        :label="t('flashFirmware.integrity.partitionLabel')"
        :model-value="integrityPartition" :disabled="busy || maintenanceBusy"
        @update:model-value="handleIntegrityPartitionSelect">
        <template #item="{ props, item }">
          <v-list-item v-bind="props" class="partition-select__item">
            <template #prepend>
              <span class="partition-select__swatch" :style="{ backgroundColor: resolveSelectItemColor(item) }" />
            </template>
            <v-list-item-title>{{ resolveSelectItemLabel(item) }}</v-list-item-title>
          </v-list-item>
        </template>
        <template #selection="{ item }">
          <span v-if="item" class="partition-select__selection">
            <span class="partition-select__swatch" :style="{ backgroundColor: resolveSelectItemColor(item) }" />
            <span>{{ resolveSelectItemLabel(item) }}</span>
          </span>
        </template>
      </v-select>
      <p v-if="partitionOptions.length" class="integrity-helper">
        {{ t('flashFirmware.integrity.helper') }}
      </p>
      <v-row density="comfortable" class="flash-progress-row">
        <v-col cols="12" md="6">
          <v-text-field :model-value="md5Offset" :label="t('flashFirmware.integrity.startOffset')" placeholder="0x0" density="comfortable"
            :disabled="busy || maintenanceBusy" @update:model-value="value => emit('update:md5Offset', value)" />
        </v-col>
        <v-col cols="12" md="6">
          <v-text-field :model-value="md5Length" :label="t('flashFirmware.integrity.lengthBytes')" placeholder="0x100000" density="comfortable"
            :disabled="busy || maintenanceBusy" @update:model-value="value => emit('update:md5Length', value)" />
        </v-col>
      </v-row>
      <div class="tools-card__actions">
        <v-btn color="primary" variant="tonal" :disabled="busy || maintenanceBusy" @click="emit('compute-md5')"
          data-testid="tool-integrity-run">
          <v-icon start>mdi-fingerprint</v-icon>
          {{ t('flashFirmware.integrity.computeButton') }}
        </v-btn>
      </div>
      <v-alert v-if="md5Status" :type="md5StatusType" variant="tonal" density="comfortable" border="start" class="mt-3">
        {{ md5Status }}
      </v-alert>
      <v-alert v-else-if="md5Result" type="success" variant="tonal" density="comfortable" border="start" class="mt-3">
        {{ t('flashFirmware.integrity.md5Label') }} <code>{{ md5Result }}</code>
        <span v-if="md5Connection"> · {{ md5Connection }}</span>
      </v-alert>
    </v-card-text>
  </v-card>
  <v-dialog :model-value="flashProgressDialog.visible" persistent max-width="420" class="progress-dialog">
    <v-card class="progress-dialog__card">
      <v-card-title class="progress-dialog__title">
        <v-icon start color="primary">mdi-lightning-bolt</v-icon>
        {{ t('flashFirmware.progress.flashTitle') }}
      </v-card-title>
      <v-card-text class="progress-dialog__body">
        <div class="progress-dialog__label">
          {{ flashProgressDialog.label || t('flashFirmware.progress.preparingFlash') }}
        </div>
        <div v-if="flashProgressDialog.transfer && !flashProgressDialog.indeterminate" class="text-caption">
          {{ t('flashUx.rate', flashProgressDialog.transfer) }}
        </div>
        <v-progress-linear :model-value="flashProgressDialog.value" height="24" color="primary" rounded striped
          :indeterminate="flashProgressDialog.indeterminate === true" />
      </v-card-text>
      <v-card-actions class="progress-dialog__actions">
        <v-spacer />
        <v-btn color="secondary" variant="tonal" :disabled="!flashInProgress || flashStopDisabled" @click="emit('cancel-flash')">
          <v-icon start>mdi-stop</v-icon>
          {{ t('flashFirmware.progress.stop') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
  <v-dialog :model-value="downloadProgress.visible" persistent max-width="500" class="progress-dialog">
    <v-card class="progress-dialog__card">
      <v-card-title class="progress-dialog__title">
        <v-icon start color="primary">{{ computingMd5 ? 'mdi-fingerprint' : 'mdi-download' }}</v-icon>
        {{ computingMd5 ? t('flashFirmware.integrity.title') : t('flashFirmware.progress.downloadTitle') }}
      </v-card-title>
      <v-card-text class="progress-dialog__body">
        <div class="progress-dialog__label">
          {{ downloadProgress.label || (computingMd5 ? t('flashFirmware.integrity.computeButton') : t('flashFirmware.progress.preparingDownload')) }}
        </div>
        <div v-if="downloadProgress.transfer && !downloadProgress.indeterminate && !computingMd5 && !downloadStopping" class="text-caption">
          {{ t('flashUx.rate', downloadProgress.transfer) }}
        </div>
        <v-progress-linear :model-value="downloadProgress.value" height="24" color="primary" rounded striped
          :indeterminate="computingMd5 || downloadProgress.indeterminate === true" />
      </v-card-text>
      <v-card-actions class="progress-dialog__actions">
        <v-spacer />
        <v-btn color="secondary" variant="tonal" :disabled="downloadStopping" @click="emit('cancel-download')">
          <v-icon start>mdi-stop</v-icon>
          {{ t('flashFirmware.progress.stop') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { FirmwareRow } from '../utils/firmware';
import FirmwarePreview from './FirmwarePreview.vue';
import { useI18n } from 'vue-i18n';
import type {
  AlertType,
  EraseFlashPayload,
  FlashOffsetPreset,
  FlashPartitionOption,
  FirmwareInputValue,
  PartitionOptionValue,
  ProgressDialogState,
  RegisterOption,
  RegisterReference,
} from '../types/flash-firmware';

const props = withDefaults(
  defineProps<{
    recentDownloads: { name: string; board: string; size: string; date: string }[];
    flashOffset: string;
    selectedPreset?: string | number | null;
    offsetPresets?: FlashOffsetPreset[];
    eraseFlash: boolean;
    busy: boolean;
    canFlash: boolean;
    protectedMode?: boolean;
    canProgram?: boolean;
    capacity?: number;
    firmwareIssue?: string;
    firmwareRows?: FirmwareRow[];
    restoring?: boolean;
    programStatus?: string | null;
    programStatusType?: AlertType;
    fileKey?: number;
    flashStopDisabled?: boolean;
    flashInProgress: boolean;
    flashProgress: number;
    flashProgressDialog?: ProgressDialogState;
    maintenanceBusy?: boolean;
    espstubTrial?: boolean;
    computingMd5?: boolean;
    downloadStopping?: boolean;
    registerAddress?: string;
    registerValue?: string;
    registerMask?: string;
    selectedRegisterInfo?: RegisterOption | null;
    validRegisterTest?: boolean;
    registerOptions?: RegisterOption[];
    chipName?: string;
    registerReference?: RegisterReference | null;
    registerReadResult?: string | null;
    registerStatus?: string | null;
    registerStatusType?: AlertType;
    md5Offset?: string;
    md5Length?: string;
    md5Result?: string | null;
    md5Connection?: string;
    md5Status?: string | null;
    md5StatusType?: AlertType;
    flashReadOffset?: string;
    flashReadLength?: string;
    flashReadStatus?: string | null;
    flashReadStatusType?: AlertType;
    partitionOptions?: FlashPartitionOption[];
    selectedPartition?: PartitionOptionValue | null;
    integrityPartition?: PartitionOptionValue | null;
    downloadProgress?: ProgressDialogState;
  }>(),
  {
    firmwareRows: () => [],
    selectedPreset: null,
    offsetPresets: () => [],
    maintenanceBusy: false,
    espstubTrial: false,
    computingMd5: false,
    downloadStopping: false,
    registerAddress: '',
    registerValue: '',
    registerOptions: () => [],
    registerReference: null,
    registerReadResult: null,
    registerStatus: null,
    registerStatusType: 'info',
    md5Offset: '0x0',
    md5Length: '',
    md5Result: null,
    md5Status: null,
    md5StatusType: 'info',
    flashReadOffset: '0x0',
    flashReadLength: '',
    flashReadStatus: null,
    flashReadStatusType: 'info',
    partitionOptions: () => [],
    selectedPartition: null,
    integrityPartition: null,
    flashProgressDialog: () => ({ visible: false, value: 0, label: '', indeterminate: false }),
    downloadProgress: () => ({ visible: false, value: 0, label: '' }),
  },
);

const emit = defineEmits<{
  (e: 'update:flashOffset', value: string): void;
  (e: 'update:selectedPreset', value: string | number | null): void;
  (e: 'update:eraseFlash', value: boolean): void;
  (e: 'firmware-input', value: FirmwareInputValue): void;
  (e: 'batch-offset', index: number, value: string): void;
  (e: 'flash'): void;
  (e: 'apply-preset', value: string | number | null): void;
  (e: 'update:registerAddress', value: string): void;
  (e: 'update:registerValue', value: string): void;
  (e: 'update:registerMask', value: string): void;
  (e: 'read-register'): void;
  (e: 'write-register'): void;
  (e: 'update:md5Offset', value: string): void;
  (e: 'update:md5Length', value: string): void;
  (e: 'compute-md5'): void;
  (e: 'update:flashReadOffset', value: string): void;
  (e: 'update:flashReadLength', value: string): void;
  (e: 'update:selectedPartition', value: PartitionOptionValue | null): void;
  (e: 'download-flash'): void;
  (e: 'download-partition'): void;
  (e: 'download-all-partitions'): void;
  (e: 'clear-downloads'): void;
  (e: 'compare-partition', file: File): void;
  (e: 'download-archive'): void;
  (e: 'download-used-flash'): void;
  (e: 'download-entire-flash'): void;
  (e: 'cancel-flash'): void;
  (e: 'erase-flash', payload: EraseFlashPayload): void;
  (e: 'cancel-download'): void;
  (e: 'select-register', value: string | null): void;
  (e: 'update:integrityPartition', value: PartitionOptionValue | null): void;
}>();

const advanced = ref(true);
const comparisonOpen = ref(false);
const comparisonFile = ref<File | null>(null);
const comparisonTarget = computed(() => props.partitionOptions.find(p => p.value === props.selectedPartition));
function compare() {
  const file = comparisonFile.value;
  if (!file || file.size !== comparisonTarget.value?.size) return;
  comparisonOpen.value = false;
  emit('compare-partition', file);
}

const { t } = useI18n();
const registerBusy = computed(() => props.busy || props.maintenanceBusy);
const registerPlaceholder = computed(() =>
  props.registerOptions.find(item => item.label === 'GPIO_OUT_REG')?.address ?? props.registerOptions[0]?.address
);
const allowedMask = computed(() => props.selectedRegisterInfo?.writeMask);
const registerValueDisabled = computed(() => props.protectedMode || registerBusy.value || (props.espstubTrial && !allowedMask.value));
const flashWriteDisabled = computed(() => props.protectedMode || (props.espstubTrial && !props.canProgram) || props.busy || props.maintenanceBusy);

const batch = computed(() => props.firmwareRows.length > 1);

function setOffset(index: number, offset: string) {
  if (batch.value) emit('batch-offset', index, offset);
  else {
    emit('update:selectedPreset', props.offsetPresets.some(preset => preset.value === offset) ? offset : null);
    emit('update:flashOffset', offset);
  }
}

function handlePresetChange(value: string | number | null) {
  emit('update:selectedPreset', value);
  emit('apply-preset', value);
}

const integrityPartition = computed<PartitionOptionValue | null>(() => props.integrityPartition ?? null);

function handleIntegrityPartitionSelect(value: PartitionOptionValue | null) {
  emit('update:integrityPartition', value);
}

const PARTITION_COLOR_FALLBACK = 'var(--v-theme-primary)';

function unwrapSelectItem(item: unknown): unknown {
  if (item && typeof item === 'object' && 'raw' in item) {
    return (item as { raw?: unknown }).raw ?? item;
  }
  return item;
}

function resolveSelectItemLabel(item: unknown): string {
  const raw = unwrapSelectItem(item);
  if (raw && typeof raw === 'object' && 'label' in raw) {
    const label = (raw as { label?: unknown }).label;
    return typeof label === 'string' ? label : '';
  }
  return '';
}

function resolveSelectItemAddress(item: unknown): string {
  const raw = unwrapSelectItem(item);
  if (raw && typeof raw === 'object' && 'address' in raw) {
    const address = (raw as { address?: unknown }).address;
    return typeof address === 'string' ? address : '';
  }
  return '';
}

function resolveSelectItemColor(item: unknown): string {
  return resolvePartitionColor(unwrapSelectItem(item));
}

function resolvePartitionColor(option: unknown): string {
  if (option && typeof option === 'object' && 'color' in option) {
    const color = (option as { color?: unknown }).color;
    if (typeof color === 'string' && color) {
      return color;
    }
  }
  return PARTITION_COLOR_FALLBACK;
}
</script>

<style scoped>
.tools-card {
  border-radius: 18px;
  border: 1px solid color-mix(in srgb, var(--v-theme-primary) 16%, transparent);
  background: color-mix(in srgb, var(--v-theme-surface) 94%, transparent);
}

.tools-card__title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  font-size: 0.95rem;
}

.tools-card__body {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.tools-card__actions {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}

.flash-tools__hint {
  font-size: 0.78rem;
  margin-top: -4px;
}

.download-progress {
  flex: 1 1 100%;
  min-width: 260px;
}

.backup-scope {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
}

.backup-scope--full {
  background: rgba(var(--v-theme-primary), 0.09);
  border-radius: 10px;
  padding: 16px;
}

.erase-tools summary {
  cursor: pointer;
  padding-block: 8px;
}

.tools-card__body .v-btn {
  white-space: normal;
  height: auto;
  min-height: 36px;
  padding-block: 8px;
  max-width: 100%;
}

.partition-tools {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.partition-tools__actions {
  justify-content: flex-start;
}

.progress-dialog__card {
  padding: 20px;
}

.progress-dialog__title {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-weight: 600;
}

.progress-dialog__body {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.progress-dialog__label {
  font-size: 0.95rem;
}

.progress-dialog__actions {
  justify-content: flex-end;
}

.register-quick-select {
  max-width: 420px;
}

.register-info {
  font-size: 0.9rem;
  line-height: 1.3;
}

.register-info__title {
  font-weight: 600;
  margin-bottom: 4px;
}

.register-info__address {
  font-family: 'Fira Code', 'Courier New', monospace;
  font-size: 0.85rem;
  margin-bottom: 4px;
}

.register-info__description {
  margin-bottom: 4px;
}

.register-info__link a {
  color: inherit;
  text-decoration: underline;
}

.partition-select__item {
  gap: 10px;
}

.partition-select__selection {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.partition-select__swatch {
  width: 14px;
  height: 14px;
  border-radius: 999px;
  border: 1px solid rgba(0, 0, 0, 0.1);
  display: inline-block;
}

.advanced-warning {
  font-size: 0.9rem;
  line-height: 1.4;
}

.integrity-select {
  max-width: 420px;
}

.integrity-helper {
  font-size: 0.85rem;
  color: color-mix(in srgb, var(--v-theme-on-surface) 70%, transparent);
  margin-top: -4px;
}
</style>
