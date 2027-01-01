<template>
  <div class="filesystem-manager" :class="{ explorer: fileTools }" @keydown="handleShortcut" @dragover.prevent="handleDragOver" @dragleave.prevent="handleDragLeave" @drop.prevent="handleDrop">
    <v-alert v-if="error" type="error" variant="tonal" density="comfortable" border="start" class="mb-3">
      {{ error }}
    </v-alert>
    <v-alert v-else-if="readOnly" type="warning" variant="tonal" density="comfortable" border="start" class="mb-3">
      {{ readOnlyMessage }}
    </v-alert>

    <div class="volume-header">
      <div class="filesystem-manager__controls">
        <h2>{{ compact ? fsLabel : partitionHeading }}</h2>
        <v-select :items="partitions" item-title="label" item-value="id" density="compact" hide-details
          class="filesystem-partition-select" :label="compact ? undefined : t('filesystem.partitionSelectLabel')"
          :aria-label="t('filesystem.partitionSelectLabel')"
          :model-value="selectedPartitionId" :disabled="loading || busy || saving || !partitions.length"
          @update:model-value="value => emit('select-partition', value)" />
        <v-btn color="primary" variant="tonal" :disabled="!hasPartition || loading || busy || saving"
          :title="localOnly ? undefined : t('filesUx.refresh')" @click="emit('refresh')">
          <v-icon :start="!compact">mdi-refresh</v-icon>
          <span :class="{ 'sr-only': compact }">{{ t('filesystem.controls.read') }}</span>
        </v-btn>
        <v-btn v-if="!compact" color="secondary" variant="outlined" :disabled="(inspectionMode && !hasClient) || !hasPartition || loading || busy || saving"
          @click="emit('backup')">
          <v-icon start>mdi-tray-arrow-down</v-icon>
          {{ t('filesystem.controls.backup') }}
        </v-btn>
        <v-menu location="bottom end">
          <template #activator="{ props: menu }">
            <v-btn v-bind="menu" variant="text" data-testid="partition-actions" :aria-label="t('filesUx.partitionActions')"
              :disabled="locked || !hasPartition">
              <span class="d-none d-lg-inline">{{ t('filesUx.partitionActions') }}</span>
              <v-icon>mdi-dots-vertical</v-icon>
            </v-btn>
          </template>
          <v-list density="compact" class="file-actions-list">
            <v-list-item v-if="compact" prepend-icon="mdi-tray-arrow-down" :title="t('filesystem.controls.backup')"
              :disabled="!hasClient || locked" @click="emit('backup')" />
            <v-list-item v-if="compact && inspectionDetails" prepend-icon="mdi-information-outline"
              :title="t('filesUx.details')" :active="detailsOpen" @click="detailsOpen = !detailsOpen" />
            <v-list-item v-if="fileTools" prepend-icon="mdi-chart-donut" data-testid="volume-storage" :title="t('volumeTools.storage')"
              :disabled="locked || !inspectionDetails" @click="volumeToolsDialog?.storage()" />
            <v-list-item v-if="fileTools" prepend-icon="mdi-folder-zip-outline" :title="t('editorUx.folder')"
              :disabled="locked || !files.length" @click="fileTools.archive()" />
            <v-list-item prepend-icon="mdi-upload" :title="t('filesystem.controls.restore')"
              data-testid="volume-restore" role="menuitem" :aria-disabled="!canRestore" :disabled="!canRestore" @click="triggerRestore" />
            <v-divider />
            <v-list-item prepend-icon="mdi-delete-sweep" base-color="error" data-testid="volume-format"
              :title="t('filesystem.controls.format')" :subtitle="!backupDone ? t('filesystem.edit.backup') : undefined"
              role="menuitem" :aria-disabled="!canEdit || !backupDone" :disabled="!canEdit || !backupDone" @click="emit('format')" />
          </v-list>
        </v-menu>
        <v-btn v-if="!fileTools && !localOnly" color="primary" variant="elevated"
          :disabled="readOnly || !dirty || !backupDone || saving || loading || busy || !hasClient"
          @click="emit('save')">
          <v-icon start>mdi-content-save-outline</v-icon>
          {{ t('filesystem.controls.save') }}
        </v-btn>
      </div>
      <v-alert v-if="!fileTools && !backupDone" type="warning" variant="tonal" density="compact" border="start">
        {{ t('filesystem.backupReminder', {
          backup: t('filesystem.controls.backup'),
          save: t('filesystem.controls.save'),
        }) }}
      </v-alert>
      <p v-if="dirty && !fileTools" class="text-caption text-medium-emphasis mb-0">
        {{ t('filesystem.saveHint', { save: t('filesystem.controls.save') }) }}
      </p>
      <div class="volume-summary" :class="{ 'volume-summary--expanded': detailsOpen }">
        <dl v-if="inspectionDetails && selectedPartition" class="littlefs-details">
          <div>
            <dt class="text-caption text-medium-emphasis">{{ t('filesystem.partitionSelectLabel') }}</dt>
            <dd>{{ selectedPartition.label }}</dd>
          </div>
          <div>
            <dt class="text-caption text-medium-emphasis">{{ t('filesystem.inspection.format') }}</dt>
            <dd>
              <v-chip size="small" variant="outlined" color="info">
                {{ inspectionFormat }}
              </v-chip>
            </dd>
          </div>
          <template v-if="'fatBits' in inspectionDetails">
            <div>
              <dt class="text-caption text-medium-emphasis">{{ t('filesystem.inspection.wearLevelling') }}</dt>
              <dd>{{ t(inspectionDetails.wearLevelled ? 'filesystem.inspection.idfV2' : 'filesystem.inspection.none') }}</dd>
            </div>
            <div>
              <dt class="text-caption text-medium-emphasis">{{ t('filesystem.inspection.sectorSize') }}</dt>
              <dd>{{ byteCount(inspectionDetails.sectorSize) }}</dd>
            </div>
            <div>
              <dt class="text-caption text-medium-emphasis">{{ t('filesystem.inspection.clusterSize') }}</dt>
              <dd>{{ byteCount(inspectionDetails.sectorSize * inspectionDetails.sectorsPerCluster) }}</dd>
            </div>
            <div>
              <dt class="text-caption text-medium-emphasis">{{ t('filesystem.inspection.clusterCount') }}</dt>
              <dd>{{ inspectionDetails.clusterCount.toLocaleString(locale) }}</dd>
            </div>
          </template>
          <template v-else>
            <div>
              <dt class="text-caption text-medium-emphasis">{{ t('filesystem.inspection.blockSize') }}</dt>
              <dd>{{ byteCount(inspectionDetails.blockSize) }}</dd>
            </div>
            <div>
              <dt class="text-caption text-medium-emphasis">{{ t('filesystem.inspection.blockCount') }}</dt>
              <dd>{{ inspectionDetails.blockCount.toLocaleString(locale) }}</dd>
            </div>
            <template v-if="'pageSize' in inspectionDetails">
              <div>
                <dt class="text-caption text-medium-emphasis">{{ t('filesystem.inspection.pageSize') }}</dt>
                <dd>{{ byteCount(inspectionDetails.pageSize) }}</dd>
              </div>
              <div class="volume-pages">
                <dt class="text-caption text-medium-emphasis">{{ t('filesystem.inspection.pagesInUse') }}</dt>
                <dd>{{ inspectionDetails.usedPages.toLocaleString(locale) }} / {{ inspectionDetails.totalPages.toLocaleString(locale) }}</dd>
              </div>
            </template>
            <div v-else>
              <dt class="text-caption text-medium-emphasis">{{ t('filesystem.inspection.nameMax') }}</dt>
              <dd>{{ byteCount(inspectionDetails.nameMax) }}</dd>
            </div>
          </template>
        </dl>
        <div v-if="usage?.capacityBytes" class="filesystem-usage">
          <div class="d-flex align-center">
            <span>
              {{ t('filesystem.usage.used', {
                percent: usagePercent.toLocaleString(locale),
                used: formatSize(usage.usedBytes),
                capacity: formatSize(usage.capacityBytes),
              }) }}
            </span>
            <v-chip v-if="diskVersion" size="small" variant="outlined" color="info" class="ml-2">
              <v-icon start size="small">mdi-information-outline</v-icon>
              {{ t('filesystem.versionLabel', { version: diskVersionLabel }) }}
            </v-chip>
          </div>
          <v-progress-linear :aria-label="t('filesystem.filesTitle')" :model-value="usagePercent" height="8" rounded color="primary" />
          <div class="text-caption text-medium-emphasis d-flex flex-wrap ga-2">
            <span>{{ t('filesystem.usage.free', { free: formatSize(usage.freeBytes) }) }}</span>
            <span v-if="inspectionDetails && detailsOpen">
              {{ t('fatBits' in inspectionDetails ? 'filesystem.inspection.dataCapacity' : 'filesystem.inspection.capacity',
                { size: byteCount(usage.capacityBytes) }) }}
            </span>
          </div>
        </div>
        <v-progress-linear v-if="inspectionDetails && 'pageSize' in inspectionDetails && inspectionDetails.totalPages"
          :aria-label="t('filesystem.inspection.pagesInUse')"
          :model-value="100 * inspectionDetails.usedPages / inspectionDetails.totalPages" height="8" rounded color="primary" />
        <span v-if="lastReadAt && (!compact || detailsOpen)" class="text-caption text-medium-emphasis">
          {{ t('filesUx.lastRead', { time: new Date(lastReadAt).toLocaleTimeString(locale) }) }}
        </span>
        <v-btn v-if="inspectionDetails && !compact" size="small" variant="text" :aria-expanded="detailsOpen"
          :append-icon="detailsOpen ? 'mdi-chevron-up' : 'mdi-chevron-down'" @click="detailsOpen = !detailsOpen">
          {{ t('filesUx.details') }}
        </v-btn>
      </div>
    </div>

    <v-alert v-if="showLoadCancelledBanner" type="warning" variant="tonal" density="comfortable" border="start"
      class="filesystem-load-cancelled">
      {{ loadCancelledMessageText }}
    </v-alert>

    <v-card v-else :variant="dragActive ? 'outlined' : 'flat'" class="file-browser">
      <div v-if="!fileTools" class="d-flex flex-wrap ga-2 align-center px-4 py-2">
        <h2>{{ t('filesystem.filesTitle') }}</h2>
        <v-chip v-if="dirty" color="warning" size="small" variant="tonal">
          {{ t('filesystem.unsavedChanges') }}
        </v-chip>
        <v-spacer />
      </div>
      <v-card-text class="browser-body">
        <div class="filesystem-pathbar">
          <nav class="filesystem-breadcrumbs" :aria-label="t('filesystem.filesTitle')">
            <v-btn v-if="!atRoot" icon="mdi-arrow-up" variant="text" size="small" :disabled="locked"
              :aria-label="t('filesUx.up')" :title="t('filesUx.up')" @click="emit('navigate-up')" />
            <template v-for="(crumb, idx) in breadcrumbs" :key="crumb.path">
              <v-icon v-if="idx" size="16">mdi-chevron-right</v-icon>
              <button type="button" class="path-part" :disabled="locked" :aria-current="idx === breadcrumbs.length - 1 ? 'location' : undefined"
                @click="emit('navigate', crumb.path)">
                <v-icon v-if="idx === 0" color="info" size="20">mdi-folder-open-outline</v-icon>
                {{ idx === 0 && atRoot ? t('filesUx.root') : crumb.label }}
              </button>
            </template>
            <span v-if="fileTools" class="text-caption text-medium-emphasis">{{ fileCountLabel }}</span>
          </nav>
          <v-spacer />
          <template v-if="fileTools">
            <v-btn v-if="compact" :icon="showSearch ? 'mdi-close' : 'mdi-magnify'" size="small" variant="text" :aria-expanded="showSearch"
              :aria-label="t('filesystem.filter.search')" @click="toggleSearch" />
            <v-text-field v-if="!compact || showSearch" ref="searchField" v-model="fileSearch" class="file-search"
              density="compact" variant="outlined" clearable @keydown.esc="closeSearch"
              :label="t('filesystem.filter.search')" hide-details prepend-inner-icon="mdi-magnify" />
            <v-menu v-if="!compact || showSearch" location="bottom end">
              <template #activator="{ props: toggle }">
                <v-btn v-bind="toggle" class="file-filter" :aria-label="t('filesystem.filter.type')" :title="t('filesystem.filter.type')"
                  icon="mdi-filter-variant" size="small" :color="fileTypeFilter === 'all' ? undefined : 'primary'"
                  :variant="fileTypeFilter === 'all' ? 'text' : 'tonal'" />
              </template>
              <v-list density="compact">
                <v-list-item :title="t('volumeTools.recursive')" :active="recursive" data-testid="search-all-folders"
                  :prepend-icon="recursive ? 'mdi-checkbox-marked' : 'mdi-checkbox-blank-outline'" @click="recursive = !recursive" />
                <v-divider />
                <v-list-item v-for="opt in fileFilterOptions" :key="opt.value" :active="opt.value === fileTypeFilter"
                  :title="opt.label" @click="fileTypeFilter = opt.value" />
              </v-list>
            </v-menu>
          </template>
          <v-menu v-if="compact" location="bottom end">
            <template #activator="{ props: toggle }">
              <v-btn v-bind="toggle" variant="flat" color="primary" prepend-icon="mdi-plus" append-icon="mdi-chevron-down"
                size="small" :disabled="!canEdit">{{ t('filesUx.add') }}</v-btn>
            </template>
            <v-list density="comfortable">
              <v-list-item prepend-icon="mdi-upload" :title="t('filesUx.addFiles')" @click="picker?.click()" />
              <v-list-item prepend-icon="mdi-file-plus-outline" :title="t('volumeTools.newFile')" @click="volumeToolsDialog?.newFile()" />
              <v-list-item v-if="!flat" prepend-icon="mdi-folder-plus-outline" :title="t('filesystem.controls.newFolder')" @click="promptNewFolder" />
            </v-list>
          </v-menu>
          <v-btn v-if="fileTools && !compact" variant="outlined" size="small" class="new-file" prepend-icon="mdi-file-plus-outline"
            :disabled="!canEdit" @click="volumeToolsDialog?.newFile()">{{ t('volumeTools.newFile') }}</v-btn>
          <v-btn v-if="!flat && !compact" variant="outlined" size="small" class="new-folder" prepend-icon="mdi-folder-plus-outline"
            :disabled="readOnly || !hasClient || locked" @click="promptNewFolder">
            {{ t('filesystem.controls.newFolder') }}
          </v-btn>
          <div v-if="fileTools" class="upload-picker" :class="{ 'd-none': compact }">
            <v-btn v-if="!compact" color="primary" variant="flat" prepend-icon="mdi-plus" :disabled="!canEdit"
              :title="t('filesystem.upload.dropHintFolder')" @click="picker?.click()">{{ t('filesUx.addFiles') }}</v-btn>
            <input ref="picker" :key="pickerKey" class="d-none" type="file" multiple :aria-label="t('filesUx.addFiles')"
              :disabled="!canEdit" @change="pickFiles" />
          </div>
        </div>
        <v-chip v-if="recursive" class="mb-2 me-2" closable size="small" color="primary" @click:close="recursive = false">
          {{ t('volumeTools.recursive') }}
        </v-chip>
        <v-chip v-if="fileTools && fileTypeFilter !== 'all'" class="mb-2" closable size="small" @click:close="fileTypeFilter = 'all'">
          {{ getCategoryLabel(fileTypeFilter) }}
        </v-chip>
        <div v-if="dragActive" class="drop-overlay">{{ t('filesystem.upload.dropHintFolder') }}</div>
        <template v-if="!fileTools">
          <v-btn class="filesystem-tools-toggle" size="small" variant="tonal" block :aria-expanded="toolsOpen"
            :append-icon="toolsOpen ? 'mdi-chevron-up' : 'mdi-chevron-down'" @click="toolsOpen = !toolsOpen">
            {{ t('filesystem.upload.uploadButton') }} · {{ t('filesystem.filter.search') }}
          </v-btn>
          <div :class="{ 'filesystem-tools-collapsed': !toolsOpen }">
            <v-row align="center" density="compact">
              <v-col cols="12" sm="5">
                <div>
                  <v-file-input v-model="uploadFile" density="compact" hide-details accept="*/*"
                    :label="t('filesystem.upload.selectFile')"
                    prepend-icon="mdi-file-upload" class="upload-picker"
                    :disabled="readOnly || !hasClient || loading || busy || saving" />
                </div>
              </v-col>
              <v-col cols="auto">
                <div>
                  <v-btn color="primary" variant="tonal"
                    :disabled="readOnly || !uploadFile || !hasClient || loading || busy || saving || uploadBlocked"
                    @click="submitUpload">
                    <v-icon start>mdi-upload</v-icon>
                    {{ t('filesystem.upload.uploadButton') }}
                  </v-btn>
                </div>
              </v-col>
              <v-col>
                <div v-if="!inspectionMode || hasClient">
                    <div class="filesystem-dropzone__hint">
                      <v-icon size="32">mdi-cloud-upload-outline</v-icon>
                      <div class="filesystem-dropzone__hint-text">
                        <strong>{{ t('filesystem.upload.dropHintFolder') }}</strong>
                      </div>
                    </div>
                </div>
              </v-col>
            </v-row>
          </div>

          <div v-if="files.length" class="filesystem-table__toolbar mt-3"
            :class="{ 'filesystem-tools-collapsed': !toolsOpen && !fileSearch && fileTypeFilter === 'all' }">
            <v-text-field v-model="fileSearch" :label="t('filesystem.filter.search')" variant="outlined" density="comfortable" clearable
              hide-details prepend-inner-icon="mdi-magnify"
              class="filesystem-table__filter filesystem-table__filter--search" />
            <v-select v-model="fileTypeFilter" :items="fileFilterOptions" item-title="label" item-value="value"
              :label="t('filesystem.filter.type')" density="comfortable" hide-details variant="outlined"
              class="filesystem-table__filter filesystem-table__filter--type" />
            <v-spacer />
            <v-chip v-if="files.length" color="primary" size="small" variant="outlined">
              {{ fileCountLabel }}
            </v-chip>
          </div>
        </template>
        <div v-if="fileTools && selected.length" class="d-flex align-center flex-wrap ga-2 mt-2">
          <v-chip size="small" closable @click:close="selected = []">{{ t('editorUx.selected', { count: selected.length }) }}</v-chip>
          <v-btn size="small" variant="tonal" :disabled="locked" prepend-icon="mdi-folder-zip-outline"
            @click="fileTools.archive(selected)">{{ t('editorUx.zip') }}</v-btn>
          <v-btn size="small" variant="text" color="error" :disabled="locked || readOnly || !hasClient"
            prepend-icon="mdi-delete" @click="fileTools.removeMany(selected)">{{ t('editorUx.remove') }}</v-btn>
        </div>
        <v-data-table ref="fileTable" :fixed-header="!!fileTools" :headers="headers" :items="filteredFiles" :items-per-page-options="filesPerPageOptions"
          @contextmenu:row="contextMenu"
          v-model="selected" :show-select="!!fileTools && !recursive && !!files.length" item-value="path" select-strategy="all"
          v-model:items-per-page="filesPerPage" v-model:page="filesPage" density="compact" class="filesystem-table mt-2">
          <template v-if="inspectionMode" #no-data>{{ emptyMessage }}</template>
          <template #item.name="{ item }">
            <div class="filesystem-table__label">
              <v-icon size="20" :color="fileSymbol(item).color">{{ fileSymbol(item).icon }}</v-icon>
              <button class="file-name" type="button" :title="item.path"
                :aria-label="item.type === 'dir' ? itemLabel(item) : previewLabel(item.name) + ' ' + itemLabel(item)"
                :disabled="locked || (item.type === 'file' && !isViewable(item.name))" @click="openEntry(item)">
                <bdi>{{ item.name }}</bdi>
                <small v-if="recursive" class="d-block text-medium-emphasis"><bdi>{{ parentFolder(item.path) }}</bdi></small>
              </button>
              <span v-if="rowChanges.has(item.path)" class="row-change" :class="rowChanges.get(item.path)">
                {{ t(rowChanges.get(item.path) === 'added' ? 'filesUx.added' : 'filesUx.edited') }}
              </span>
            </div>
          </template>
          <template #item.type="{ item }">
            <span class="text-medium-emphasis">{{ item.type === 'dir' ? t('filesUx.folder') :
              normalizeExtension(item.name).toUpperCase() || getCategoryLabel(getFileCategory(item.name)) }}</span>
          </template>
          <template #item.size="{ item }">
            <span v-if="item.type === 'file'">{{ formatSize(item.size) }}</span>
            <span v-else>—</span>
          </template>
          <template #item.actions="{ item }">
            <div class="filesystem-table__actions">
              <v-btn v-if="!compact && item.type === 'file'" icon="mdi-download-outline" variant="text" size="small"
                :disabled="locked" :title="t('filesystem.actions.download', { file: itemLabel(item) })"
                :aria-label="t('filesystem.actions.download', { file: itemLabel(item) })" @click="emit('download-file', item.path)" />
              <v-btn v-else-if="fileTools && !compact" icon="mdi-folder-zip-outline" variant="text" size="small"
                :disabled="locked" :aria-label="t('editorUx.zipFolder', { file: itemLabel(item) })"
                :title="t('editorUx.zipFolder', { file: itemLabel(item) })" @click="fileTools.archive([item.path], parentFolder(item.path))" />
              <v-menu v-if="fileTools" :model-value="menuPath === item.path" :target="menuPath === item.path ? menuPoint : undefined"
                location="bottom end" @update:model-value="setMenu(item.path, $event)">
                <template #activator="{ props: toggle }">
                  <v-btn v-bind="toggle" variant="text" icon="mdi-dots-vertical" size="small" data-testid="file-actions"
                    :aria-label="t('filesUx.itemActions', { file: itemLabel(item) })" :disabled="locked" />
                </template>
                <v-list density="compact" class="file-actions-list">
                  <v-list-item v-if="item.type === 'dir' || isViewable(item.name)" :title="previewLabel(item.name) + ' ' + itemLabel(item)"
                    :prepend-icon="item.type === 'dir' ? 'mdi-folder-open-outline' : previewIcon(item.name)" @click="openEntry(item)" />
                  <v-list-item v-if="hasClient && item.type === 'file' && textFile(item.name)" prepend-icon="mdi-file-edit-outline"
                    data-testid="fs-edit" :title="t('editorUx.edit', { file: itemLabel(item) })" :disabled="readOnly || locked"
                    @click="editorDialog?.edit(item.path)" />
                  <v-list-item v-if="item.type === 'file'" prepend-icon="mdi-download-outline"
                    :title="t('filesystem.actions.download', { file: itemLabel(item) })" @click="emit('download-file', item.path)" />
                  <v-list-item v-else prepend-icon="mdi-folder-zip-outline"
                    :title="t('editorUx.zipFolder', { file: itemLabel(item) })" @click="fileTools.archive([item.path], parentFolder(item.path))" />
                  <template v-if="hasClient">
                    <v-list-item prepend-icon="mdi-content-copy" data-testid="fs-copy"
                      :title="t('volumeTools.copyItem', { file: itemLabel(item) })" :disabled="!canEdit" @click="volumeToolsDialog?.transfer(item.path, false)" />
                    <v-list-item prepend-icon="mdi-folder-move-outline" data-testid="fs-move"
                      :title="t('volumeTools.moveItem', { file: itemLabel(item) })" :disabled="!canEdit" @click="volumeToolsDialog?.transfer(item.path, true)" />
                  </template>
                  <template v-if="hasClient && (!flat || item.type === 'file')">
                    <v-list-item prepend-icon="mdi-rename-box-outline" data-testid="fs-rename"
                      :title="t('filesystem.edit.renameItem', { file: itemLabel(item) })" :disabled="readOnly || locked" @click="promptRename(item)" />
                    <v-divider />
                    <v-list-item prepend-icon="mdi-delete-outline" data-testid="fs-delete" base-color="error"
                      :title="t('filesystem.actions.delete', { file: itemLabel(item) })" :disabled="readOnly || locked"
                      @click="emit('delete-file', item.path)" />
                  </template>
                </v-list>
              </v-menu>
              <v-btn v-else icon="mdi-delete" variant="text" size="small" :disabled="readOnly || locked"
                :aria-label="t('filesystem.actions.delete', { file: itemLabel(item) })" @click="emit('delete-file', item.path)" />
            </div>
          </template>
          <template #bottom="{ pageCount }">
            <div v-if="!fileTools || filteredFiles.length > 10" class="d-flex flex-wrap align-center justify-space-between pa-3">
              <div class="text-caption text-medium-emphasis">
                <template v-if="filteredFiles.length">
                  {{ fileCountLabel }}
                </template>
                <template v-else-if="!inspectionMode">
                  <v-alert type="warning" variant="tonal" border="start">
                    {{ t('filesystem.noMatches') }}
                  </v-alert>
                </template>
              </div>
              <v-pagination v-if="inspectionMode && pageCount > 1" v-model="filesPage" :length="pageCount"
                :total-visible="3" density="compact" />
              <div class="d-flex align-center gap-2">
                <v-select v-model="filesPerPage" :items="filesPerPageOptions" density="compact" hide-details
                  style="max-width: 140px" />
                <span class="text-caption text-medium-emphasis">{{ t('filesystem.pagination.itemsPerPage') }}</span>
              </div>
            </div>
          </template>
        </v-data-table>
      </v-card-text>
    </v-card>

    <div v-if="fileTools && (dirty || fileTools.canRedo() || fileTools.canUndo())" class="draft-bar" data-testid="draft-bar">
      <div v-if="dirty" class="draft-caption" role="status">
        <strong>{{ t('filesystem.unsavedChanges') }}</strong>
        <span v-if="!saving" class="text-caption text-medium-emphasis">{{ t(localOnly ? 'filesUx.exportOnly' : 'filesUx.local') }}</span>
      </div>
      <div class="draft-history">
        <v-btn icon="mdi-undo" size="small" variant="text" :title="t('filesUx.undoLast')" :aria-label="t('filesUx.undoLast')"
          aria-keyshortcuts="Control+z Meta+z" :disabled="!fileTools.canUndo() || !canEdit" @click="fileTools.undoLast()" />
        <v-btn icon="mdi-redo" size="small" variant="text" :title="t('filesUx.redo')" :aria-label="t('filesUx.redo')"
          aria-keyshortcuts="Control+Shift+z Meta+Shift+z" :disabled="!fileTools.canRedo() || !canEdit" @click="fileTools.redoLast()" />
      </div>
      <template v-if="dirty">
        <v-btn variant="text" color="primary" :disabled="locked" @click="reviewOpen = true">
          {{ t('filesUx.review', { count: pending.length }) }}
        </v-btn>
        <v-btn :variant="localOnly ? 'flat' : 'outlined'" :color="localOnly ? 'primary' : undefined"
          :disabled="locked || !hasClient" prepend-icon="mdi-download" @click="fileTools.exportImage()">
          {{ t(compact ? 'filesUx.export' : 'editorUx.export') }}
        </v-btn>
        <v-btn v-if="!localOnly" color="primary" variant="flat" :disabled="!canEdit"
          :prepend-icon="backupDone ? 'mdi-content-save-outline' : 'mdi-tray-arrow-down'"
          @click="backupDone ? emit('save') : emit('backup')">
          {{ t(backupDone ? 'filesystem.controls.save' : 'filesUx.backupFirst') }}
        </v-btn>
      </template>
    </div>

    <input ref="restoreInput" type="file" class="d-none" @change="handleRestoreFile" />
    <VolumeToolsDialog v-if="fileTools" ref="volumeToolsDialog" :tools="fileTools" :current-path="currentPath"
      :busy="locked" :read-only="readOnly || !hasClient" :error="error" :fs-label="fsLabel" :selected-partition-id="selectedPartitionId" />
    <FilesystemPreviewPanel v-if="fileTools" ref="previewPanel" :tools="fileTools" :busy="locked"
      :files="fileTable?.sortedItems ?? filteredFiles" :resolve-preview="getPreviewInfo" :editable="hasClient && !readOnly"
      @download="path => emit('download-file', path)" @edit="path => editorDialog?.edit(path)" />
    <FilesystemEditorDialog v-if="fileTools && hasClient" ref="editorDialog" :tools="fileTools"
      :busy="locked || readOnly" :error="error" />

    <v-dialog v-model="reviewOpen" scrollable max-width="620">
      <v-card>
        <v-card-title class="text-wrap">{{ t('filesUx.review', { count: pending.length }) }}</v-card-title>
        <v-card-subtitle v-if="selectedPartition" class="text-wrap">
          {{ selectedPartition.label }} · {{ inspectionFormat }} · 0x{{ selectedPartition.offset.toString(16).toUpperCase() }}
        </v-card-subtitle>
        <v-card-text>
          <v-alert v-if="error" type="error" density="compact" variant="tonal" class="mb-2">{{ error }}</v-alert>
          <div v-for="item in pending" :key="item.path ?? '/'" class="volume-change">
            <div>
              <span class="text-caption text-medium-emphasis">{{ t('filesUx.' + item.kind) }}</span>
              <div v-if="item.path !== null">
                <v-icon size="small">{{ item.directory ? 'mdi-folder-outline' : 'mdi-file-outline' }}</v-icon>
                <bdi>{{ item.path }}</bdi>
                <div v-if="item.blocked" class="text-caption">{{ t('filesUx.folderFirst') }}</div>
              </div>
            </div>
            <v-btn v-if="item.path !== null" variant="text" size="small" color="primary" prepend-icon="mdi-undo"
              :aria-label="t('filesUx.undoPath', { path: item.path })"
              :disabled="item.blocked || saving || busy || loading || readOnly" @click="emit('undo', item.path)">
              {{ t('filesUx.undo') }}
            </v-btn>
          </div>
          <p v-if="!localOnly" class="mt-3 text-caption">{{ backupDone ? t('filesystem.saveHint', { save: t('filesystem.controls.save') })
            : t('filesystem.edit.backup') }}</p>
        </v-card-text>
        <v-card-actions class="flex-wrap">
          <v-btn variant="text" color="warning" :disabled="busy || loading || saving || readOnly" @click="emit('undo', null)">
            {{ t('filesUx.undoAll') }}
          </v-btn>
          <v-spacer />
          <v-btn variant="text" @click="reviewOpen = false">{{ t('filesystem.preview.close') }}</v-btn>
          <v-btn v-if="localOnly && fileTools" color="primary" variant="tonal" :disabled="locked || !hasClient"
            @click="reviewOpen = false; fileTools.exportImage()">{{ t('editorUx.export') }}</v-btn>
          <v-btn v-else-if="!localOnly" color="primary" variant="tonal" :disabled="busy || loading || saving || readOnly || !hasClient"
            @click="reviewOpen = false; backupDone ? emit('save') : emit('backup')">
            {{ t(backupDone ? 'filesystem.controls.save' : 'filesystem.controls.backup') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="newFolderDialog" max-width="420">
      <v-card>
        <v-card-title class="text-h6">
          <v-icon start>{{ renamePath ? 'mdi-pencil' : 'mdi-folder-plus' }}</v-icon>
          {{ t(renamePath ? 'filesystem.edit.rename' : 'filesystem.dialog.newFolderTitle') }}
        </v-card-title>
        <v-card-text>
          <v-text-field v-model="newFolderName" :label="t(renamePath ? 'filesystem.edit.newName' : 'filesystem.dialog.folderName')" autofocus clearable @keydown.enter.prevent="confirmNewFolder" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="newFolderDialog = false">{{ t('filesystem.dialog.cancel') }}</v-btn>
          <v-btn color="primary" variant="tonal" :disabled="!newFolderName?.trim()" @click="confirmNewFolder">
            {{ t(renamePath ? 'filesystem.edit.rename' : 'filesystem.dialog.create') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { useI18n } from 'vue-i18n';
import type { DataTableHeader } from 'vuetify';
import type { PendingChange } from '../utils/filesystemChanges';
import { textFile, type FileTools } from '../utils/filesystemTools';
import VolumeToolsDialog from './VolumeToolsDialog.vue';
import FilesystemPreviewPanel from './FilesystemPreviewPanel.vue';
import FilesystemEditorDialog from './FilesystemEditorDialog.vue';
import type {
  FatfsDetails,
  SpiffsDetails,
  FilePreviewInfo,
  FilePreviewInfoResolver,
  FilePreviewMode,
  FilesystemPartitionOption,
  FilesystemUsage,
  PartitionId,
} from '../types/filesystem';
import type { LittlefsDetails, LittlefsDiskVersionFormatter, LittlefsEntry, LittlefsUploadPayload } from '../types/littlefs';

type FileCategory = 'all' | 'text' | 'image' | 'audio' | 'other';
type FileFilterOption = { value: FileCategory; label: string };
type Breadcrumb = { label: string; path: string };

const props = withDefaults(
  defineProps<{
    partitions?: FilesystemPartitionOption[];
    selectedPartitionId?: PartitionId | null;
    lastReadAt?: number | null;
    pending?: PendingChange[];
    files?: LittlefsEntry[];
    currentPath?: string;
    status?: string;
    loading?: boolean;
    busy?: boolean;
    saving?: boolean;
    inspectionMode?: boolean;
    fileTools?: FileTools;
    localOnly?: boolean;
    inspectionDetails?: LittlefsDetails | FatfsDetails | SpiffsDetails | null;
    readOnly?: boolean;
    readOnlyReason?: string;
    dirty?: boolean;
    backupDone?: boolean;
    error?: string | null;
    hasPartition?: boolean;
    hasClient?: boolean;
    usage?: FilesystemUsage;
    diskVersion?: number;
    formatDiskVersion?: LittlefsDiskVersionFormatter | null;
    uploadBlocked?: boolean;
    uploadBlockedReason?: string;
    isFileViewable?: FilePreviewInfoResolver;
    getFilePreviewInfo?: FilePreviewInfoResolver | null;
    fsLabel?: string;
    partitionTitle?: string;
    loadCancelled?: boolean;
    loadCancelledMessage?: string;
    readOnlyMessage?: string;
    emptyStateMessage?: string;
  }>(),
  {
    partitions: () => [],
    selectedPartitionId: null,
    pending: () => [],
    files: () => [],
    currentPath: '/',
    status: '',
    loading: false,
    busy: false,
    saving: false,
    inspectionMode: false,
    inspectionDetails: null,
    readOnly: false,
    readOnlyReason: '',
    dirty: false,
    backupDone: false,
    error: null,
    hasPartition: false,
    hasClient: false,
    usage: () => ({
      capacityBytes: 0,
      usedBytes: 0,
      freeBytes: 0,
    }),
    diskVersion: 0,
    formatDiskVersion: null,
    uploadBlocked: false,
    uploadBlockedReason: '',
    isFileViewable: () => false,
    getFilePreviewInfo: null,
    fsLabel: 'LittleFS',
    partitionTitle: '',
    loadCancelled: false,
    loadCancelledMessage: '',
    readOnlyMessage: '',
    emptyStateMessage: '',
  },
);

const emit = defineEmits<{
  (e: 'select-partition', value: PartitionId | null): void;
  (e: 'refresh'): void;
  (e: 'backup'): void;
  (e: 'restore', file: File): void;
  (e: 'download-file', path: string): void;
  (e: 'view-file', path: string): void;
  (e: 'validate-upload', file: File | null): void;
  (e: 'upload-file', payload: LittlefsUploadPayload): void;
  (e: 'rename-file', path: string, name: string): void;
  (e: 'delete-file', path: string): void;
  (e: 'format'): void;
  (e: 'save'): void;
  (e: 'undo', path: string | null): void;
  (e: 'navigate', path: string): void;
  (e: 'navigate-up'): void;
  (e: 'new-folder', name: string): void;
  (e: 'reset-upload-block'): void;
}>();

const { t, locale } = useI18n();
const { width } = useDisplay();
const compact = computed(() => !!props.fileTools && (width.value < 760 || (width.value >= 960 && width.value < 1100)));
const picker = ref<HTMLInputElement | null>(null);
const showSearch = ref(false);
const searchField = ref<{ focus: () => void } | null>(null);
watch(compact, narrow => {
  if (narrow && (fileSearch.value || fileTypeFilter.value !== 'all' || recursive.value)) showSearch.value = true;
});
function closeSearch() {
  showSearch.value = false;
  fileSearch.value = '';
  fileTypeFilter.value = 'all';
  recursive.value = false;
}
function focusSearch() {
  showSearch.value = true;
  void nextTick(() => searchField.value?.focus());
}
function toggleSearch() {
  if (showSearch.value) closeSearch();
  else focusSearch();
}

// Only handle shortcuts while focus is inside this explorer, never in an editor or a dialog.
function handleShortcut(event: KeyboardEvent) {
  if (!props.fileTools || event.defaultPrevented || event.isComposing || event.altKey ||
      event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
  const modifier = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  if ((!modifier && key === '/') || (modifier && key === 'f')) {
    event.preventDefault();
    focusSearch();
  } else if (modifier && canEdit.value && (key === 'z' || key === 'y')) {
    event.preventDefault();
    if (event.repeat) return;
    if (key === 'y' || event.shiftKey) void props.fileTools.redoLast();
    else void props.fileTools.undoLast();
  }
}

const detailsOpen = ref(false);
const reviewOpen = ref(false);
const volumeToolsDialog = ref<InstanceType<typeof VolumeToolsDialog> | null>(null);
const fileTable = ref<{ sortedItems: LittlefsEntry[] } | null>(null);
const previewPanel = ref<InstanceType<typeof FilesystemPreviewPanel> | null>(null);
const editorDialog = ref<InstanceType<typeof FilesystemEditorDialog> | null>(null);
const selected = ref<string[]>([]);
const locked = computed(() => props.loading || props.busy || props.saving);

const canRestore = computed(() => !locked.value && (!props.inspectionMode || props.hasClient));
const canEdit = computed(() => !locked.value && !props.readOnly && props.hasClient);
const rowChanges = computed(() => new Map(props.pending
  .filter(item => item.path && (item.kind === 'added' || item.kind === 'modified'))
  .map(item => [item.path, item.kind])));

watch(() => props.pending.length, count => {
  if (!count) reviewOpen.value = false;
});

function byteCount(bytes: number) {
  return t('filesystem.inspection.bytes', { count: bytes.toLocaleString(locale.value) });
}

const uploadFile = ref<File | null>(null);
const restoreInput = ref<HTMLInputElement | null>(null);
const fileSearch = ref('');
const toolsOpen = ref(false);
const filesPerPage = ref(25);
const filesPage = ref(1);
const fileTypeFilter = ref<FileCategory>('all');
const dragActive = ref(false);
const dropQueue = ref<LittlefsUploadPayload[]>([]);

const headers = computed<DataTableHeader[]>(() => [
  { title: t('filesystem.table.name'), key: 'name', sortable: true, align: 'start' },
  ...(props.fileTools ? [{ title: t('filesystem.filter.type'), key: 'type', sortable: false, headerProps: { class: 'entry-type' }, cellProps: { class: 'entry-type' } }] : []),
  { title: t('filesystem.table.size'), key: 'size', sortable: true, align: 'start' },
  { title: compact.value ? '' : t('filesystem.table.actions'), key: 'actions', sortable: false, align: 'end',
    headerProps: { 'aria-label': t('filesystem.table.actions') } },
]);
const filesPerPageOptions = computed<Array<number | { value: number; title: string }>>(() => [
  10,
  25,
  50,
  { value: -1, title: t('filesystem.pagination.all') },
]);
const FALLBACK_TEXT_EXT = ['txt', 'log', 'json', 'csv', 'ini', 'cfg', 'conf', 'htm', 'html', 'md', 'xml'];
const FALLBACK_IMAGE_EXT = ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg'];
const FALLBACK_AUDIO_EXT = ['mp3', 'wav', 'ogg', 'oga', 'opus', 'm4a', 'aac', 'flac', 'weba', 'webm'];
const FILE_FILTER_CATEGORIES: Array<Exclude<FileCategory, 'all'>> = ['text', 'image', 'audio', 'other'];
const getCategoryLabel = (category: FileCategory): string => t(`filesystem.fileCategory.${category}`);
const recursive = ref(false);
const searchEntries = computed(() => recursive.value && props.fileTools ? props.fileTools.allEntries() : props.files);
const parentFolder = (path: string) => path.slice(0, path.lastIndexOf('/')) || '/';
const fileFilterOptions = computed<FileFilterOption[]>(() => {
  const counts: Partial<Record<Exclude<FileCategory, 'all'>, number>> = {};
  for (const file of searchEntries.value) {
    const category = getFileCategory(file.name);
    counts[category] = (counts[category] ?? 0) + 1;
  }

  const options: FileFilterOption[] = [
    {
      value: 'all',
      label: `${getCategoryLabel('all')} (${searchEntries.value.length})`,
    },
  ];

  for (const category of FILE_FILTER_CATEGORIES) {
    const count = counts[category] ?? 0;
    if (count) {
      options.push({
        value: category,
        label: `${getCategoryLabel(category)} (${count})`,
      });
    }
  }

  return options;
});

const partitionHeading = computed(() => {
  const sizeLabel = props.partitionTitle?.trim();
  const base = props.partitionTitle?.trim() || t('filesystem.partitionTitle', { fs: props.fsLabel });
  return sizeLabel
    ? t('filesystem.partitionTitleWithSize', { base, size: sizeLabel })
    : base;
});
const hasPartition = computed(() => props.hasPartition);
const hasClient = computed(() => props.hasClient);
const atRoot = computed(() => props.currentPath === '/' || props.currentPath === '');

const breadcrumbs = computed<Breadcrumb[]>(() => {
  const segments = props.currentPath.split('/').filter(Boolean);
  const crumbs: Breadcrumb[] = [{ label: '/', path: '/' }];
  let acc = '';
  segments.forEach(seg => {
    acc += `/${seg}`;
    crumbs.push({ label: seg, path: acc || '/' });
  });
  return crumbs;
});

const usagePercent = computed(() => {
  if (!props.usage || !props.usage.capacityBytes) return 0;
  if (props.usage.capacityBytes <= 0) return 0;
  const val = (props.usage.usedBytes / props.usage.capacityBytes) * 100;
  if (!Number.isFinite(val) || val < 0) return 0;
  return Math.min(100, Math.max(0, Number(val.toFixed(1))));
});

const selectedPartition = computed<FilesystemPartitionOption | null>(() =>
  props.partitions.find(partition => partition.id === props.selectedPartitionId) ?? null,
);

const showLoadCancelledBanner = computed(() => props.loadCancelled === true);
const loadCancelledMessageText = computed(() =>
  props.loadCancelledMessage?.trim() ||
  t('filesystem.loadCancelled', {
    fs: props.fsLabel,
    action: t('filesystem.controls.read'),
  }),
);

const filteredFiles = computed(() => {
  const term = fileSearch.value?.trim().toLowerCase();
  const filtered = searchEntries.value.filter(file => {
    if (fileTypeFilter.value !== 'all' && getFileCategory(file.name) !== fileTypeFilter.value) return false;
    if (term && !(recursive.value ? file.path : file.name).toLowerCase().includes(term)) return false;
    return true;
  });
  // Keep directory navigation first without changing the snapshot's order within each group.
  return props.fileTools ? filtered.sort((a, b) => Number(b.type === 'dir') - Number(a.type === 'dir')) : filtered;
});

const fileCountLabel = computed(() => {
  const total = searchEntries.value.length;
  const filtered = filteredFiles.value.length;
  if (!total) return t('filesystem.filterCount.noFiles');
  if (filtered === total && total === 1) return t('filesUx.oneItem');
  if (filtered === total) return t(searchEntries.value.some(item => item.type === 'dir') ? 'filesUx.items' : 'filesystem.filterCount.all', { count: total });
  return t('filesystem.filterCount.partial', { filtered, total });
});

const inspectionFormat = computed(() => {
  const details = props.inspectionDetails;
  if (!details) return '';
  if ('pageSize' in details) return 'SPIFFS';
  return 'fatBits' in details
    ? t('filesystem.inspection.fatFormat', { bits: details.fatBits })
    : t('filesystem.versionLabel', { version: details.version });
});

watch([() => props.selectedPartitionId, () => props.currentPath, inspectionFormat], () => {
  if (!props.inspectionMode) return;
  previewPanel.value?.close();
  uploadFile.value = null;
  newFolderDialog.value = false;
  closeSearch();
  filesPage.value = 1;
});

watch([fileSearch, fileTypeFilter, recursive, () => props.files, () => props.currentPath], () => {
  selected.value = [];
  filesPage.value = 1;
});

watch(uploadFile, file => {
  emit('validate-upload', file ?? null);
});

const pickerKey = ref(0);
function pickFiles(event: Event) {
  const batch = Array.from((event.target as HTMLInputElement).files ?? [], file => ({ file, path: file.name }));
  pickerKey.value++;
  if (batch.length && props.hasClient && !locked.value && !props.readOnly) void editorDialog.value?.upload(batch);
}

const menuPath = ref('');
const menuPoint = ref<[number, number]>();
function setMenu(path: string, open: boolean) {
  if (!open && menuPath.value !== path) return;
  menuPoint.value = undefined;
  menuPath.value = open ? path : '';
}
function contextMenu(event: MouseEvent, { item }: { item: LittlefsEntry }) {
  if (!props.fileTools || locked.value) return;
  event.preventDefault();
  menuPoint.value = [event.clientX, event.clientY];
  menuPath.value = item.path;
}
watch([locked, filteredFiles, filesPage], () => setMenu(menuPath.value, false));

function itemLabel(item: LittlefsEntry) {
  return recursive.value ? item.path : item.name;
}

function openEntry(item: LittlefsEntry) {
  if (locked.value) return;
  if (item.type === 'dir') {
    closeSearch();
    emit('navigate', item.path);
  } else if (props.fileTools) previewPanel.value?.open(item.path, getPreviewInfo(item.name));
  else if (isViewable(item.name)) emit('view-file', item.path);
}

function fileSymbol(item: LittlefsEntry) {
  if (item.type === 'dir') return { icon: 'mdi-folder', color: 'amber-darken-1' };
  const ext = normalizeExtension(item.name);
  if (ext === 'json') return { icon: 'mdi-code-json', color: 'info' };
  if (['htm', 'html', 'js', 'css', 'xml'].includes(ext)) return { icon: 'mdi-code-tags', color: 'info' };
  const kind = getFileCategory(item.name);
  if (kind === 'image') return { icon: 'mdi-image-outline', color: 'teal' };
  if (kind === 'audio') return { icon: 'mdi-music-note-outline', color: 'purple-lighten-2' };
  return { icon: kind === 'text' ? 'mdi-file-document-outline' : 'mdi-file-outline', color: undefined };
}

const error = computed(() => props.error || null);
const flat = computed(() => props.inspectionMode && props.fsLabel === 'SPIFFS');
const readOnly = computed(() => props.readOnly);
const emptyMessage = computed(() => {
  if (searchEntries.value.length) return t('filesystem.noMatches');
  if (props.inspectionDetails) return t('filesystem.filterCount.noFiles');
  if (props.fsLabel === 'SPIFFS') return t('filesystemStatus.spiffs');
  return t(props.fsLabel === 'FATFS' ? 'filesystemStatus.fatfs' : 'filesystemStatus.littlefs');
});
const readOnlyMessage = computed(() => {
  const detail = props.inspectionMode
    ? t('filesystem.inspection.hint', { action: t('filesystem.controls.read') })
    : props.readOnlyReason?.trim() || t('filesystem.readOnlyDetail');
  return t('filesystem.readOnly', {
    fs: props.fsLabel,
    detail,
  });
});
const newFolderDialog = ref(false);
const newFolderName = ref('');

function isPreviewMode(value: unknown): value is FilePreviewMode {
  return value === 'text' || value === 'image' || value === 'audio';
}

function toPreviewInfo(value: unknown): FilePreviewInfo | null {
  if (!value) {
    return null;
  }
  if (typeof value === 'string') {
    return isPreviewMode(value) ? { mode: value } : null;
  }
  if (value === true) {
    return { mode: 'text' };
  }
  if (typeof value === 'object' && value && 'mode' in value) {
    const mode = (value as { mode?: unknown }).mode;
    if (!isPreviewMode(mode)) {
      return null;
    }
    const mime = (value as { mime?: unknown }).mime;
    const ext = (value as { ext?: unknown }).ext;
    return {
      mode,
      mime: typeof mime === 'string' ? mime : undefined,
      ext: typeof ext === 'string' ? ext : undefined,
    };
  }
  return null;
}

function normalizeExtension(name = '') {
  if (typeof name !== 'string') {
    return '';
  }
  const idx = name.lastIndexOf('.');
  if (idx === -1) {
    return '';
  }
  return name.slice(idx + 1).toLowerCase();
}

function getFileCategory(name = ''): Exclude<FileCategory, 'all'> {
  const info = getPreviewInfo(name);
  if (info?.mode === 'text') return 'text';
  if (info?.mode === 'image') return 'image';
  if (info?.mode === 'audio') return 'audio';
  const ext = normalizeExtension(name);
  if (FALLBACK_TEXT_EXT.includes(ext) || textFile(name)) return 'text';
  if (FALLBACK_IMAGE_EXT.includes(ext)) return 'image';
  if (FALLBACK_AUDIO_EXT.includes(ext)) return 'audio';
  return 'other';
}

function getPreviewInfo(name?: string): FilePreviewInfo | null {
  if (!name) {
    return null;
  }
  if (typeof props.getFilePreviewInfo === 'function') {
    const info = toPreviewInfo(props.getFilePreviewInfo(name));
    if (info) {
      return info;
    }
  }
  if (typeof props.isFileViewable === 'function') {
    return toPreviewInfo(props.isFileViewable(name));
  }
  return null;
}

function isViewable(name?: string): boolean {
  return !!getPreviewInfo(name) || !!(props.fileTools && name && textFile(name));
}

function previewIcon(name?: string): string {
  const info = getPreviewInfo(name);
  if (info?.mode === 'audio') {
    return 'mdi-headphones';
  }
  return 'mdi-eye';
}

function previewLabel(name?: string): string {
  const info = getPreviewInfo(name);
  if (info?.mode === 'audio') {
    return t('filesystem.preview.listen');
  }
  return t('filesystem.preview.view');
}

function formatSize(bytes: unknown): string {
  const value = typeof bytes === 'number' ? bytes : Number(bytes);
  if (!Number.isFinite(value)) return '';
  if (value <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = value;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  const formatted = val % 1 === 0 ? val.toFixed(0) : val.toFixed(1);
  return `${formatted} ${units[idx]}`;
}

const diskVersion = computed(() => props.diskVersion);
const diskVersionLabel = computed(() => {
  if (!diskVersion.value) return '';
  const formatter = props.formatDiskVersion;
  if (typeof formatter !== 'function') return String(diskVersion.value);
  return formatter(diskVersion.value);
});

function triggerRestore(): void {
  const input = restoreInput.value;
  if (input) {
    input.value = '';
    input.click();
  }
}

function handleRestoreFile(event: Event): void {
  const input = event.target as HTMLInputElement | null;
  const file = input?.files?.[0] ?? null;
  if (!file) return;
  emit('restore', file);
  if (input) {
    input.value = '';
  }
}

function handleDragOver(): void {
  if (props.readOnly || !props.hasClient || props.loading || props.busy || props.saving) return;
  dragActive.value = true;
}

function handleDragLeave(): void {
  dragActive.value = false;
}

function handleDrop(event: DragEvent): void {
  if (props.readOnly || !props.hasClient || props.loading || props.busy || props.saving) return;
  dragActive.value = false;
  const items = Array.from(event.dataTransfer?.items ?? []);
  const files = Array.from(event.dataTransfer?.files ?? []);
  if (!items.length && !files.length) return;
  void processDroppedItems(items, files);
}

function getWebkitEntry(item: DataTransferItem): FileSystemEntry | null {
  const maybe = item as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null };
  if (typeof maybe.webkitGetAsEntry !== 'function') {
    return null;
  }
  return maybe.webkitGetAsEntry();
}

async function processDroppedItems(items: DataTransferItem[], fallbackFiles: File[] = []): Promise<void> {
  emit('reset-upload-block');
  const partition = props.selectedPartitionId;
  const folder = props.currentPath;
  const entryMap = new Map<string, LittlefsUploadPayload>(); // path -> payload
  const filesForSizeCheck: Array<{ size: number; path: string }> = [];
  let sawDirectory = false;

  function isFileEntry(entry: FileSystemEntry): entry is FileSystemFileEntry {
    return entry.isFile && typeof (entry as Partial<FileSystemFileEntry>).file === 'function';
  }

  function isDirectoryEntry(entry: FileSystemEntry): entry is FileSystemDirectoryEntry {
    return entry.isDirectory && typeof (entry as Partial<FileSystemDirectoryEntry>).createReader === 'function';
  }

  async function readAllEntries(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
    const out: FileSystemEntry[] = [];
    async function readChunk(): Promise<void> {
      const entries = await new Promise<FileSystemEntry[]>((resolve, reject) => {
        reader.readEntries(resolve, reject);
      });
      if (entries.length) {
        out.push(...entries);
        await readChunk();
      }
    }
    await readChunk();
    return out;
  }

  async function traverseEntry(entry: FileSystemEntry | null, pathPrefix = ''): Promise<void> {
    if (!entry) return;
    if (isFileEntry(entry)) {
      const file = await new Promise<File>((resolve, reject) => {
        entry.file(resolve, reject);
      });
      const relPath = pathPrefix ? `${pathPrefix}/${file.name}` : file.name;
      entryMap.set(relPath, { file, path: relPath });
      filesForSizeCheck.push({ size: file.size, path: relPath });
    } else if (isDirectoryEntry(entry)) {
      const reader = entry.createReader();
      const entries = await readAllEntries(reader);
      const prefix = pathPrefix ? `${pathPrefix}/${entry.name}` : entry.name;
      // always record the directory itself so the parent can create/skip it
      if (!entryMap.has(prefix)) {
        entryMap.set(prefix, { file: null, path: prefix, isDir: true });
      }
      for (const child of entries) {
        await traverseEntry(child, prefix);
      }
      sawDirectory = true;
    }
  }

  for (const item of items) {
    const entry = getWebkitEntry(item);
    if (entry) {
      await traverseEntry(entry);
    } else {
      const file = item.getAsFile();
      if (file) {
        entryMap.set(file.name, { file, path: file.name });
        filesForSizeCheck.push({ size: file.size, path: file.name });
      }
    }
  }

  // Always merge plain FileList to catch items not exposed via webkit entries
  if (!sawDirectory && fallbackFiles.length) {
    entryMap.clear();
    filesForSizeCheck.length = 0;
    for (const file of fallbackFiles) {
      entryMap.set(file.name, { file, path: file.name });
      filesForSizeCheck.push({ size: file.size, path: file.name });
    }
  } else if (!sawDirectory) {
    for (const file of fallbackFiles) {
      if (!entryMap.has(file.name)) {
        entryMap.set(file.name, { file, path: file.name });
        filesForSizeCheck.push({ size: file.size, path: file.name });
      }
    }
  }

  if (props.inspectionMode) {
    if (partition === props.selectedPartitionId && folder === props.currentPath && !props.busy && props.hasClient) {
      void editorDialog.value?.upload([...entryMap.values()]);
    }
    return;
  }
  console.info(
    '[ESPConnect-LittleFS] drop items:',
    Array.from(entryMap.values()).map(e => `${e.isDir ? 'dir' : 'file'} ${e.path}`),
    'totalFiles:',
    filesForSizeCheck.length,
    'rawItems:',
    items.length,
    'fallbackFiles:',
    fallbackFiles.length,
  );

  for (const entry of entryMap.values()) {
    emit('upload-file', { ...entry });
  }
}

function submitUpload(): void {
  const file = uploadFile.value;
  if (!file) return;
  emit('reset-upload-block');
  emit('upload-file', { file, path: file.name });
  uploadFile.value = null;
}

const renamePath = ref('');
function promptRename(item: { path: string; name: string }) {
  renamePath.value = item.path;
  newFolderName.value = item.name;
  newFolderDialog.value = true;
}

function promptNewFolder(): void {
  renamePath.value = '';
  newFolderName.value = '';
  newFolderDialog.value = true;
}

function confirmNewFolder(): void {
  const name = newFolderName.value?.trim();
  if (!name) {
    newFolderDialog.value = false;
    return;
  }
  if (renamePath.value) emit('rename-file', renamePath.value, name);
  else emit('new-folder', name);
  newFolderDialog.value = false;
}
</script>

<style scoped>
.filesystem-manager {
  display: flex;
  flex-direction: column;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
  container-type: inline-size;
}

.volume-header {
  padding: 12px 16px;
  background: rgba(var(--v-theme-on-surface), .075);
}

.file-browser { background: rgba(var(--v-theme-on-surface), .035); }
.filesystem-manager h2 {
  margin: 0;
  font-size: 1.25rem;
  font-weight: 500;
  line-height: 1.35;
}

.filesystem-tools-toggle {
  display: none;
}

@media (max-width: 650px) {
  .filesystem-manager .filesystem-tools-toggle {
    display: flex;
    margin-bottom: 8px;
  }

  .filesystem-manager .filesystem-tools-collapsed {
    display: none;
  }
}

.filesystem-partition-select {
  flex: 0 1 190px;
  margin-inline-end: auto;
  min-width: min(165px, 100%);
}

.filesystem-manager__controls {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.filesystem-load-cancelled {
  margin-bottom: 0;
}

.volume-summary {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  margin-top: 8px;
  gap: 6px 12px;
}

.volume-summary > .filesystem-usage,
.volume-summary > .v-progress-linear {
  flex: 1 1 auto;
  margin: 0;
}

.volume-summary:not(.volume-summary--expanded) .littlefs-details {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
}

.volume-summary:not(.volume-summary--expanded) .littlefs-details > div:not(:nth-child(2), .volume-pages),
.volume-summary:not(.volume-summary--expanded) .littlefs-details > div:nth-child(2) dt {
  display: none;
}

.draft-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 6px 10px;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  background: rgba(var(--v-theme-on-surface), .075);
  padding: 10px 16px;
}
.draft-caption { display: flex; flex-direction: column; margin-inline-end: auto; }
.draft-history { display: flex; }
.file-browser .browser-body { padding-block: 12px 6px; }
.filesystem-manager:has(.draft-bar) .filesystem-table :deep(.v-table__wrapper) {
  max-height: max(230px, 100dvh - 408px);
}
.volume-change {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  overflow-wrap: anywhere;
  gap: 8px;
  padding: 8px 0;
}

.littlefs-details {
  margin: 0;
  padding: 0;
  display: grid;
  flex: 1 1 100%;
  grid-template-columns: repeat(auto-fit, minmax(min(132px, 100%), 1fr));
  gap: 12px;
  overflow-wrap: anywhere;
}

.littlefs-details dd {
  margin: 0;
  font-weight: 500;
}

.filesystem-usage {
  font-size: .875rem;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
}

.volume-summary > .v-progress-linear,
.filesystem-usage > .v-progress-linear { flex: 1 1 85px; max-width: 190px; }
.filesystem-usage > .v-progress-linear { order: -1; }

@container (max-width: 650px) {
  .volume-header { padding: 10px; }
  .filesystem-manager h2 { font-size: 1rem; }
  .filesystem-partition-select { flex: 1 1 130px; min-width: 115px; }
  .filesystem-manager__controls .v-btn { min-width: 36px; padding-inline: 8px; }
  .volume-summary { gap: 4px 8px; font-size: .8rem; }
  .volume-summary > .v-progress-linear { max-width: none; }
  .filesystem-usage > .v-progress-linear { flex-basis: 100%; max-width: none; }
}

.filesystem-pathbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}

.filesystem-breadcrumbs {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.filesystem-table__toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.filesystem-table__filter {
  min-width: 240px;
  max-width: 320px;
}

.filesystem-table__filter--type {
  min-width: 200px;
}

.filesystem-table__actions {
  display: inline-flex;
  gap: 6px;
}

.filesystem-table__label {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 9px;
  max-width: min(38vw, 430px);
  padding-block: 5px;
}
.row-change {
  padding: 2px 7px;
  font-size: .75rem;
  font-weight: 500;
  border-radius: 5px;
  color: #864000;
  background: #ffedc9;
}
.row-change.added { color: #12613c; background: #d6f2e3; }
.explorer:has(.v-theme--dark) .row-change { color: #ffce85; background: #584025; }
.explorer:has(.v-theme--dark) .row-change.added { color: #9ce8c5; background: #244738; }
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.path-part, .file-name {
  min-height: 30px;
  min-width: 0;
  max-width: 100%;
  background: none;
  border: none;
  border-radius: 3px;
  padding: 0;
  cursor: pointer;
  font-size: .9375rem;
  font-weight: 500;
  color: inherit;
  text-align: start;
  overflow-wrap: anywhere;
}
.file-name:disabled { cursor: default; }
.file-name:not(:disabled):hover, .path-part:hover { text-decoration: underline; }
.path-part:focus-visible, .file-name:focus-visible { outline: 2px solid rgb(var(--v-theme-info)); outline-offset: 2px; }
.file-search { flex: 0 1 240px; min-width: 135px; }
.filesystem-table { background: transparent; }
.file-actions-list { max-width: min(340px, 92vw); }
.explorer .filesystem-table :deep(.v-data-table__td) { overflow-wrap: anywhere; }
.explorer .filesystem-table :deep(.entry-type) { max-width: 145px; }
.explorer .filesystem-table :deep(.v-data-table__th) { background: rgba(var(--v-theme-on-surface), .045); }
.explorer .filesystem-table :deep(.v-table__wrapper) { background-color: rgb(var(--v-theme-surface)); }
.explorer .filesystem-table :deep(tbody) { background-color: rgba(var(--v-theme-on-surface), .035); }
.explorer .filesystem-table :deep(thead) { background-color: rgb(var(--v-theme-surface)); }
.explorer .filesystem-table :deep(.v-selection-control) { min-width: 28px; }
.explorer .filesystem-table :deep(td:last-child) { white-space: nowrap; width: 1%; }
.explorer .filesystem-table :deep(td:nth-last-child(2)) { white-space: nowrap; padding-inline-start: 12px; }
.explorer .filesystem-table :deep(th:first-child:has(.v-checkbox-btn)) { width: 42px; }
.explorer .filesystem-breadcrumbs { overflow-wrap: anywhere; }
.file-actions-list :deep(.v-list-item-title), .file-actions-list :deep(.v-list-item-subtitle) {
  white-space: normal;
  overflow-wrap: anywhere;
  -webkit-line-clamp: unset;
}
.drop-overlay {
  position: absolute;
  inset: 4px;
  z-index: 3;
  background: rgba(var(--v-theme-surface), .93);
  color: rgb(var(--v-theme-info));
  border: 2px dashed;
  display: grid;
  place-content: center;
  pointer-events: none;
}
@container (max-width: 740px) {
  .explorer .filesystem-table :deep(.entry-type) { display: none; }
  .explorer .filesystem-pathbar { gap: 4px; }
  .explorer .file-search { flex: 1 1 calc(100% - 50px); order: 1; }
  .explorer .file-filter { order: 2; }
  .explorer .filesystem-manager__controls { gap: 4px; }
  .explorer .filesystem-pathbar > .v-btn { min-height: 36px; }
  .explorer .browser-body .file-name, .explorer .path-part { min-height: 36px; }
  .filesystem-manager:not(.explorer) .filesystem-table :deep(tr > :is(th, td)) { padding-inline: 4px; }
  .filesystem-manager:not(.explorer) .filesystem-table__actions { flex-wrap: wrap; gap: 0; max-width: 88px; }
  .explorer .filesystem-manager__controls .v-btn { min-width: 36px; padding-inline: 4px; }
  .explorer .filesystem-partition-select { flex: 1 1 96px; min-width: 92px; }
  .explorer .filesystem-manager__controls h2 { margin-right: 4px; }
  .explorer .volume-summary { gap: 5px 8px; }
  .explorer .filesystem-usage { font-size: .75rem; flex: 1 1 190px; }
  .explorer .browser-body { padding: 7px 9px; }
  .explorer .filesystem-table :deep(tr > :is(th, td)) { padding-inline: 3px; font-size: .8125rem; }
  .explorer .filesystem-table :deep(td) { height: 46px; }
  .explorer .filesystem-table :deep(th:first-child:has(.v-checkbox-btn)) { width: 34px; }
  .explorer .filesystem-table :deep(.v-selection-control__wrapper) { width: 30px; }
  .explorer .filesystem-table__label { gap: 2px 5px; max-width: 100%; }
  .explorer .file-name { font-size: .875rem; flex: 0 1 auto; max-width: calc(100% - 25px); }
  .explorer .row-change { font-size: .6875rem; padding: 2px 5px; margin-inline-end: 4px; }
  .explorer .filesystem-breadcrumbs { gap: 4px; }
  .explorer .filesystem-breadcrumbs .text-caption { font-size: .75rem; }
  .explorer .draft-bar { padding: 8px; gap: 5px; justify-content: space-between; }
  .explorer .draft-caption { font-size: .875rem; }
  .explorer .draft-bar > .v-btn { flex-grow: 1; height: auto; min-height: 36px; font-size: .8125rem; padding-inline: 6px; }
  .explorer .draft-bar :deep(.v-btn__content) { white-space: normal; overflow-wrap: anywhere; }
  .explorer:has(.draft-bar) .filesystem-table :deep(.v-table__wrapper) { max-height: max(200px, 100dvh - 480px); }
}
@container (max-width: 460px) {
  .explorer .draft-bar > .v-btn:first-of-type { flex-basis: 100%; }
  .explorer .filesystem-table :deep(th:nth-last-child(2)) { white-space: nowrap; }
  .explorer .draft-caption { flex: 1 1 calc(100% - 100px); }
  .explorer .volume-summary .text-caption { font-size: .75rem; }
  .explorer .filesystem-table__label { max-width: calc(100cqw - 174px); }
}

@container (max-width: 340px) {
  .explorer .filesystem-breadcrumbs .text-caption { display: none; }
  .explorer .filesystem-table__label { max-width: calc(100cqw - 157px); }
}

.filesystem-dropzone__hint {
  display: flex;
  align-items: center;
  gap: 8px;
  color: color-mix(in srgb, var(--v-theme-on-surface) 82%, transparent);
}

.filesystem-dropzone__hint-text {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}
</style>
