import { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import type { RemovalPreview, StackSizeBreakpoint } from '@shared/types'
import { checkRemovable } from '@shared/filter-removal'
import { isSmallStackTier, isStackTier } from '@shared/stack-tiers'
import { getActiveMatch } from '../../shared/activeMatch'
import { ItemSummary } from '../../components/ItemSummary'
import { FilterBlockEditor, type SaveState } from './filter-block-editor'
import { HideItemSection } from './filter-block-editor/HideItemSection'
import { TierNavigator, switchableSiblings } from './TierNavigator'
import { getItemIconUrl, RARITY_COLORS } from './filter-panel/constants'
import { CollapsedHeader } from './filter-panel/CollapsedHeader'
import { SaveButton } from './filter-panel/SaveButton'
import { BreakpointEditor } from './filter-panel/BreakpointEditor'
import { tierAbove } from './filter-panel/tier-above'
import { UniquesForBase } from './filter-panel/UniquesForBase'
import { ZoneToggle } from './filter-panel/ZoneToggle'
import type { FilterPanelProps, PendingThreshold } from './filter-panel/types'
import { useBreakpointHoming } from './filter-panel/useBreakpointHoming'
import { useStackCardOpen } from './filter-panel/useStackCardOpen'
import { useStackSizeSelection } from './filter-panel/useStackSizeSelection'
import { m } from '@shared/paraglide/messages.js'

/** True for a range the player split off, as opposed to one FilterBlade made. */
const isAddedSize = (range: StackSizeBreakpoint | undefined): boolean =>
  !!range?.activeMatch && isStackTier(range.activeMatch.block)

export function FilterPanel({
  data,
  selectedBpIndex,
  onSelectBp,
  selectedQualityBpIndex,
  onSelectQualityBp,
  selectedStrandBpIndex,
  onSelectStrandBp,
  onClose,
  onOpenAudit,
  onOpenTools,
  onOpenDustExplore,
  onOpenDivExplore,
  onOpenWiki,
  onOpenPoeDb,
  onOpenNinja,
  tierSisterOpen,
  onToggleTierSister,
  tierSisterSide,
  currentZone,
  useCurrentZoneAreaLevel,
  onToggleZoneAreaLevel,
}: FilterPanelProps): JSX.Element {
  const { item, stackBreakpoints, qualityBreakpoints, strandBreakpoints } = data
  const hasBreakpoints = stackBreakpoints && stackBreakpoints.length > 1
  const hasQualityBreakpoints = qualityBreakpoints && qualityBreakpoints.length > 1
  const hasStrandBreakpoints = strandBreakpoints && strandBreakpoints.length > 1
  const [blockSaveState, setBlockSaveState] = useState<SaveState | null>(null)
  const handleSaveStateChange = useCallback((s: SaveState) => setBlockSaveState(s), [])
  const [pendingThreshold, setPendingThreshold] = useState<PendingThreshold | null>(null)
  const [thresholdSaving, setThresholdSaving] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [thresholdError, setThresholdError] = useState<string | null>(null)

  // Set when the selected range is a stack size the player added.
  const selectedStack = selectedBpIndex === null ? undefined : stackBreakpoints?.[selectedBpIndex]
  const selectedAddedSize = isAddedSize(selectedStack) ? selectedStack?.min : undefined

  const hasPendingThreshold = pendingThreshold !== null
  const isDirty = (blockSaveState?.isDirty ?? false) || hasPendingThreshold
  const isSaving = (blockSaveState?.saving ?? false) || thresholdSaving
  const isSaved = !isDirty && !isSaving && ((blockSaveState?.saved ?? false) || false)

  const handleSave = async (): Promise<void> => {
    if (blockSaveState?.isDirty) blockSaveState.save()
    if (pendingThreshold) {
      setThresholdSaving(true)
      setThresholdError(null)
      const api =
        pendingThreshold.type === 'stack'
          ? window.api.updateStackThresholds
          : pendingThreshold.type === 'strand'
            ? window.api.updateStrandThresholds
            : window.api.updateQualityThresholds
      const result = await api(pendingThreshold.oldValue, pendingThreshold.newValue, JSON.stringify(item))
      setThresholdSaving(false)
      if (result.ok) {
        if (selectedAddedSize === pendingThreshold.oldValue) stayOnStackSize(pendingThreshold.newValue)
        setPendingThreshold(null)
      } else {
        setThresholdError(result.error ?? 'Failed to update threshold')
      }
    }
  }

  useBreakpointHoming(hasBreakpoints, stackBreakpoints, item.stackSize, onSelectBp)
  useBreakpointHoming(hasQualityBreakpoints, qualityBreakpoints, item.quality, onSelectQualityBp)
  useBreakpointHoming(hasStrandBreakpoints, strandBreakpoints, item.memoryStrands ?? 0, onSelectStrandBp)
  // After the homing calls, so a size the player just edited wins over the stack in hand.
  const stayOnStackSize = useStackSizeSelection(item.baseType, stackBreakpoints, onSelectBp)

  const stackCard = useStackCardOpen(item.baseType)

  // One open range when nothing in the filter depends on the stack size yet.
  const stackRanges: StackSizeBreakpoint[] = stackBreakpoints?.length
    ? stackBreakpoints
    : [
        {
          min: 1,
          max: Infinity,
          activeMatch: data.matches.find((e) => e.isFirstMatch) ?? null,
          tierGroup: data.tierGroup,
        },
      ]

  const handleSplit = async (range: number, size: number): Promise<void> => {
    if (!data.stackLooks || thresholdSaving) return
    const tier = tierAbove(data.stackLooks, stackRanges[range].tierGroup?.currentTier)
    setThresholdSaving(true)
    setThresholdError(null)
    const result = await window.api.addStackSize(size, tier, JSON.stringify(item))
    setThresholdSaving(false)
    if (result.ok) stayOnStackSize(size)
    else setThresholdError(result.error ?? m.filter_unknown_error())
  }

  const handleHideSmall = async (limit: number): Promise<void> => {
    if (isSaving || isDirty) return
    setThresholdSaving(true)
    setThresholdError(null)
    try {
      const result = await window.api.hideSmallStacks(limit, JSON.stringify(item))
      if (result.ok) stayOnStackSize(1)
      else setThresholdError(result.error ?? m.filter_unknown_error())
    } catch (err) {
      setThresholdError(String(err))
    } finally {
      setThresholdSaving(false)
    }
  }

  const handleRemoveSize = async (range: number): Promise<void> => {
    const match = stackRanges[range].activeMatch
    if (!match || thresholdSaving) return
    setThresholdSaving(true)
    setThresholdError(null)
    // Before the call, because the fresh data can arrive ahead of the reply.
    stackCard.setOpen(true)
    const result = await window.api.removeStackSize(match.blockIndex, JSON.stringify(item))
    setThresholdSaving(false)
    if (!result.ok) setThresholdError(result.error ?? m.filter_unknown_error())
  }

  const { match: displayMatch, tierGroup: activeTierGroup } = getActiveMatch(
    data,
    selectedBpIndex,
    selectedQualityBpIndex,
    selectedStrandBpIndex,
  )

  // A lower cutoff has no look or shared tier to edit.
  const small = !!displayMatch && isSmallStackTier(displayMatch.block)
  useEffect(() => {
    if (small) setBlockSaveState(null)
  }, [small])

  // Continue chain for the active primary: every matching block up to and
  // including the primary, in file order. `undefined` when the primary isn't
  // in `data.matches` (e.g. a breakpoint override picked a match out of band)
  // -- downstream callers fall back to single-block behavior in that case.
  const activeChain = ((): typeof data.matches | undefined => {
    if (!displayMatch) return undefined
    const idx = data.matches.findIndex((entry) => entry.blockIndex === displayMatch.blockIndex)
    if (idx < 0) return undefined
    return data.matches.slice(0, idx + 1)
  })()
  const continuePreamble = activeChain?.slice(0, -1).map((entry) => entry.block) ?? []

  // Where this item lands once the active tier stops naming it. Resolved in the
  // main process: the renderer's match list stops at the active block, so it has
  // no view of what follows. `undefined` while in flight, `null` when nothing
  // else catches the item.
  const [preview, setPreview] = useState<RemovalPreview | undefined>(undefined)
  // Keyed by value, not object identity, so a fresh `item` reference per render
  // cannot fire an IPC round trip per render.
  const itemJson = useMemo(() => JSON.stringify(item), [item])
  const activeBlockIndex = small ? undefined : displayMatch?.blockIndex
  useEffect(() => {
    if (activeBlockIndex === undefined) return
    let cancelled = false
    setPreview(undefined)
    window.api
      .previewFallThrough(activeBlockIndex, itemJson)
      .then((r) => {
        if (!cancelled) setPreview(r)
      })
      .catch(() => {
        if (!cancelled)
          setPreview({
            landsOn: null,
            tierCount: 0,
            skipped: [],
            hideDestination: null,
            alreadyHidden: false,
            flipTier: null,
          })
      })
    return () => {
      cancelled = true
    }
  }, [activeBlockIndex, itemJson])

  const removalCheck = displayMatch ? checkRemovable(displayMatch.block, item.baseType) : undefined
  // The navigator hosts the removal row. It renders whenever it has something to
  // offer -- which now includes a lone tier, since the Remove row is itself a
  // choice. It still bails when there is no tier group at all (no tier tag, or
  // siblings differing only by threshold so the slider owns navigation), and for
  // a locked exception tier with no removal available. Those cases fall back to
  // the standalone card so the capability never silently vanishes.
  const navigatorWillRender = !!activeTierGroup && (switchableSiblings(activeTierGroup).length > 0 || !!removalCheck)

  const iconUrl = getItemIconUrl(item)
  const rarityColor = RARITY_COLORS[item.rarity] ?? '#c8c8c8'

  return (
    <div className="flex flex-col flex-1 min-h-0 relative">
      <CollapsedHeader
        collapsed={collapsed}
        iconUrl={iconUrl}
        itemName={item.name}
        baseType={item.baseType}
        rarityColor={rarityColor}
        isDirty={isDirty}
        isSaving={isSaving}
        isSaved={isSaved}
        onSave={handleSave}
      />

      {/* Scrollable content */}
      <div
        ref={scrollRef}
        onScroll={() => {
          if (scrollRef.current) setCollapsed(scrollRef.current.scrollTop > 60)
        }}
        data-testid="filter-scroll"
        className="flex-1 overflow-y-auto"
      >
        <ItemSummary
          item={item}
          priceInfo={data.priceInfo}
          chaosPerDivine={data.chaosPerDivine}
          divineGraph={data.divineGraph}
          onRecolor={onOpenTools}
          onDustExplore={onOpenDustExplore}
          onDivExplore={onOpenDivExplore}
          onOpenWiki={onOpenWiki}
          onOpenPoeDb={onOpenPoeDb}
          onOpenNinja={onOpenNinja}
          rightSlot={<SaveButton isDirty={isDirty} isSaving={isSaving} isSaved={isSaved} onSave={handleSave} />}
          extraRow={
            <ZoneToggle currentZone={currentZone} enabled={useCurrentZoneAreaLevel} onChange={onToggleZoneAreaLevel} />
          }
          flush
        />
        <div className="p-3 flex flex-col gap-3">
          {!small && activeTierGroup && (
            <TierNavigator
              key={activeTierGroup.currentTier}
              group={activeTierGroup}
              baseType={item.baseType}
              item={item}
              onMoved={() => {
                if (selectedAddedSize !== undefined) stayOnStackSize(selectedAddedSize)
              }}
              preview={preview}
              removal={removalCheck}
              onRemoved={() => {}}
              selectedStack={selectedBpIndex ?? 0}
              continuePreamble={continuePreamble}
            />
          )}
          {!small && !activeTierGroup && (
            <div
              className="flex items-center gap-2 px-[10px] py-2 rounded text-[11px] text-text-dim"
              style={{ background: 'rgba(0,0,0,0.25)' }}
            >
              <span className="font-semibold text-accent">
                {displayMatch?.block.tierTag
                  ? (() => {
                      const t = displayMatch.block.tierTag!.tier
                      const tierMatch = t.match(/^t(\d+)(.*)/)
                      return tierMatch
                        ? `T${tierMatch[1]}${tierMatch[2] ? ` ${tierMatch[2]}` : ''}`
                        : t === 'exhide'
                          ? m.filter_tier_hidden()
                          : t === 'restex'
                            ? m.filter_tier_rest()
                            : t
                    })()
                  : m.filter_block_number({ index: displayMatch?.blockIndex ?? '?' })}
              </span>
              {displayMatch?.block.tierTag?.typePath && (
                <span className="text-[10px]">{displayMatch.block.tierTag.typePath.replace(/->/g, ' > ')}</span>
              )}
            </div>
          )}

          {/* Removal lives in the tier dropdown when there is one. Without a
           *  switchable sibling set the dropdown never renders, so it falls back
           *  to its own card here rather than disappearing. */}
          {!small && !navigatorWillRender && displayMatch && (
            <HideItemSection item={item} preview={preview} selectedStack={selectedBpIndex ?? 0} />
          )}

          {displayMatch?.block.conditions.some((c) => c.type === 'Rarity' && c.values.some((v) => v === 'Unique')) && (
            <UniquesForBase baseType={item.baseType} itemClass={item.itemClass} />
          )}

          {(hasBreakpoints || data.stackLooks) && (
            <BreakpointEditor
              label={m.filter_thresholds_stack()}
              thresholdType="stack"
              startValue={1}
              minBoundary={2}
              breakpoints={stackRanges}
              selectedBpIndex={selectedBpIndex}
              onSelectBp={onSelectBp}
              onPendingChange={setPendingThreshold}
              split={
                data.stackLooks && {
                  held: item.stackSize,
                  max: data.stackMax,
                  onSplit: handleSplit,
                  onHideSmall: handleHideSmall,
                  hideDisabled: isSaving || isDirty,
                  canRemove: (range) => isAddedSize(stackRanges[range]),
                  onRemove: handleRemoveSize,
                  startOpen: stackCard.startOpen,
                  onToggle: stackCard.setOpen,
                }
              }
            />
          )}

          {hasQualityBreakpoints && (
            <BreakpointEditor
              label={m.filter_thresholds_quality()}
              thresholdType="quality"
              suffix="%"
              startValue={0}
              minBoundary={1}
              breakpoints={qualityBreakpoints}
              selectedBpIndex={selectedQualityBpIndex}
              onSelectBp={onSelectQualityBp}
              onPendingChange={setPendingThreshold}
            />
          )}

          {hasStrandBreakpoints && (
            <BreakpointEditor
              label={m.filter_thresholds_strand()}
              thresholdType="strand"
              startValue={0}
              minBoundary={1}
              breakpoints={strandBreakpoints}
              selectedBpIndex={selectedStrandBpIndex}
              onSelectBp={onSelectStrandBp}
              onPendingChange={setPendingThreshold}
            />
          )}

          {thresholdError && <div className="text-[10px] text-danger px-1 py-0">{thresholdError}</div>}

          {small ? null : displayMatch ? (
            <div className="bg-bg-card rounded">
              <FilterBlockEditor
                key={`${item.name}-${item.baseType}-${displayMatch.blockIndex}-${selectedBpIndex}`}
                match={displayMatch}
                chain={activeChain && activeChain.length > 1 ? activeChain : undefined}
                itemClass={item.itemClass}
                item={item}
                onClose={onClose}
                onSaveStateChange={handleSaveStateChange}
                tierGroup={activeTierGroup}
                onOpenAudit={onOpenAudit}
                tierSisterOpen={tierSisterOpen}
                onToggleTierSister={onToggleTierSister}
                tierSisterSide={tierSisterSide}
              />
            </div>
          ) : (
            <div className="p-3 bg-bg-card rounded text-text-dim text-center text-[12px]">
              {m.filter_no_matching_blocks()}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
