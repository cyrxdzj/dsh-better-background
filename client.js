/**
 * Client half of the background bundle.
 *
 * Three responsibilities live here:
 *  - a wallpaper layer painted behind the application frame (solid color, image,
 *    or looping muted video) with fit, blur, and brightness;
 *  - a surface-transparency request routed through the theme service, so the
 *    interface lets the wallpaper through instead of covering it;
 *  - the "Background" page in the main panel: library, display controls, and the
 *    usage/rotation policy.
 *
 * Definitions, display settings, and the rotation policy persist in this
 * browser (localStorage), while media bytes live in IndexedDB as Blobs, so large
 * videos never pass through a config file or a Host round trip.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-better-background',
  factory(require) {
    'use strict'

    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useId, useRef, useState } = React

    /** Locale namespace owned by this plugin. */
    const NS = 'betterBackground'
    /** Settings-section id (nav row, section body, and its icon share it). */
    const SECTION_ID = 'better-background'
    const STORAGE_KEY = 'dsh-better-background/state/v1'
    /** Last boot snapshot, kept for bug reports; never read back by the plugin. */
    const DIAG_KEY = 'dsh-better-background/diag/v1'
    const DB_NAME = 'dsh-better-background'
    const DB_VERSION = 1
    const DB_STORE = 'media'
    const FADE_MS = 700
    const TICK_MS = 4000
    const TOKEN_SOURCE = 'better-background'
    const FITS = ['cover', 'contain', 'fill', 'tile']
    const TYPES = ['color', 'image', 'video']

    /* ------------------------------------------------------------------ */
    /* Copy                                                                */
    /* ------------------------------------------------------------------ */

    const zh = {
      panel: '背景',
      pageTitle: '背景',
      pageIntro: '给整个界面铺一层壁纸：纯色、图片，或循环播放的静音视频。',
      enable: '启用背景',
      enableHint: '关闭后立刻恢复原来的界面。',
      activeTitle: '当前背景',
      activeNone: '还没有可用的背景',
      activeDisabled: '背景已停用',
      activeEmptyHint: '在下方背景库添加一个背景，然后选中它。',
      activeFixed: '固定使用这一个背景',
      activeInterval: '定时轮换中，每 {n} 分钟切换一次',
      activeClock: '按时间表切换',
      nextSwitch: '下次切换：{when} · {name}',
      nextNoSwitchDisabled: '背景已停用，不会自动切换',
      nextNoSwitchFixed: '固定模式不会自动切换',
      nextNoSwitchPool: '没有背景参与轮换',
      nextNoSwitchSchedule: '时间表为空',
      libraryTitle: '背景库',
      libraryHint: '名称只用于区分；素材保存在当前浏览器（当前地址），清除站点数据会丢失。',
      addBackground: '添加背景',
      emptyLibrary: '还没有背景。添加一张图片、一段视频或一个纯色，就能把它设为壁纸。',
      useNow: '使用',
      useFixed: '固定使用',
      inUse: '使用中',
      today: '今天',
      tomorrow: '明天',
      edit: '编辑',
      remove: '删除',
      confirmRemove: '确认删除？',
      rotateOn: '参与轮换',
      rotateOff: '不参与轮换',
      rotateHint: '开启后进入定时轮换；按时间模式改用下方时间表。',
      displayTitle: '显示效果',
      displayHint: '作用于壁纸本身；界面不透明度越低，文字越容易受背景影响。',
      blurLabel: '高斯模糊',
      blurHint: '让背景变柔和，适合细节较多的照片。',
      brightnessLabel: '亮度',
      brightnessHint: '调低可提高前景文字对比度。',
      surfaceLabel: '界面不透明度',
      surfaceHint: '越低越能透出壁纸，0% 时界面完全透明。',
      controlOpacityLabel: '控件不透明度',
      controlOpacityHint: '相对于界面：越低越贴近界面背景，100% 时保持控件原本的颜色。',
      unitPx: 'px',
      unitPercent: '%',
      rotationTitle: '使用与轮换',
      rotationHint: '决定当前显示哪个背景，以及什么时候更换。',
      modeFixed: '固定',
      modeInterval: '定时轮换',
      modeClock: '按时间',
      modeFixedHint: '始终使用选中的那个背景。',
      modeIntervalHint: '按设定的间隔，在参与轮换的背景之间循环。',
      modeClockHint: '每天到达时间点就换成对应的背景；未到第一个时间点时沿用前一天最后一个。',
      intervalLabel: '轮换间隔',
      intervalUnit: '分钟',
      shuffleLabel: '随机顺序',
      shuffleHint: '每轮打乱顺序，避免固定次序。',
      poolLabel: '参与轮换的背景',
      poolSummary: '{count} / {total} 个背景参与轮换',
      poolEmpty: '没有背景参与轮换，请在背景库为至少一个背景打开「参与轮换」。',
      switchNow: '立即切换',
      scheduleTitle: '时间表',
      addTimePoint: '添加时间点',
      noRules: '还没有时间点。',
      atLabel: '时间',
      pickBackground: '选择背景',
      removeRule: '移除',
      resetTitle: '重置',
      resetHint: '移除所有背景、轮换记录与显示设置。',
      resetAction: '恢复默认',
      resetConfirm: '确定删除全部背景并恢复默认设置？',
      resetCancel: '取消',
      bannerStorage: '设置未能保存：浏览器存储不可用或空间不足，刷新后会丢失这次的修改。',
      bannerMedia: '有素材无法加载，可能已被浏览器清除；请重新选择文件。',
      bannerVideo: '这段视频可能无法在该浏览器中播放，建议改用 MP4（H.264）或 WebM。',
      dismiss: '知道了',
      deleteActiveWarn: '删除后会切换到「{name}」。',
      deleteRuleWarn: '有 {n} 个时间点使用它。',
      deleteLastWarn: '删除后就没有背景了。',
      colorPicker: '颜色选择器',
      colorHex: '十六进制颜色值',
      editorNew: '添加背景',
      editorEdit: '编辑背景',
      close: '关闭',
      nameLabel: '名称',
      namePlaceholder: '例如：海边黄昏',
      typeLabel: '类型',
      typeColor: '纯色',
      typeImage: '图片',
      typeVideo: '视频',
      colorLabel: '颜色',
      fileLabel: '素材',
      chooseFile: '选择文件',
      replaceFile: '更换文件',
      noFile: '未选择文件',
      fileHintImage: '支持 PNG、JPEG、WebP、GIF、AVIF 等浏览器可解码的格式。',
      fileHintVideo: '推荐 MP4（H.264）或 WebM，将静音循环播放。',
      fitLabel: '适配方式',
      fitCover: '裁剪填满',
      fitContain: '完整显示',
      fitFill: '拉伸变形',
      fitTile: '平铺重复',
      previewLabel: '预览',
      save: '保存',
      saving: '保存中…',
      cancel: '取消',
      errorName: '请填写名称。',
      errorFile: '请选择图片或视频文件。',
      errorType: '文件类型与所选背景类型不匹配。',
      errorStorage: '保存失败：浏览器存储不可用或空间不足。',
      errorSave: '保存失败，请重试。',
      warningVideo: '这段视频可能无法在该浏览器中播放，建议改用 MP4（H.264）或 WebM。',
      sizeLabel: '大小',
      unknown: '未命名',
      enabled: '已启用',
      disabled: '已停用',
    }

    const en = {
      panel: 'Background',
      pageTitle: 'Background',
      pageIntro: 'Lay a wallpaper behind the whole interface: a solid color, an image, or a looping muted video.',
      enable: 'Enable background',
      enableHint: 'Turning it off restores the original interface.',
      activeTitle: 'Current background',
      activeNone: 'No background yet',
      activeDisabled: 'Background is off',
      activeEmptyHint: 'Add one below, then select it.',
      activeFixed: 'Using this background only',
      activeInterval: 'Rotating every {n} minutes',
      activeClock: 'Following the time schedule',
      nextSwitch: 'Next switch: {when} · {name}',
      nextNoSwitchDisabled: 'Background is off, so nothing switches',
      nextNoSwitchFixed: 'Fixed mode does not switch',
      nextNoSwitchPool: 'No background is in rotation',
      nextNoSwitchSchedule: 'The schedule is empty',
      libraryTitle: 'Library',
      libraryHint: 'Names only tell backgrounds apart; media is stored in this browser (this address) and is lost when site data is cleared.',
      addBackground: 'Add background',
      emptyLibrary: 'No backgrounds yet. Add an image, a video, or a solid color to use as the wallpaper.',
      useNow: 'Use',
      useFixed: 'Pin as fixed',
      inUse: 'In use',
      today: 'Today',
      tomorrow: 'Tomorrow',
      edit: 'Edit',
      remove: 'Delete',
      confirmRemove: 'Delete?',
      rotateOn: 'In rotation',
      rotateOff: 'Not in rotation',
      rotateHint: 'When on, it joins timed rotation; schedule mode uses the time points below.',
      displayTitle: 'Display',
      displayHint: 'Applies to the wallpaper itself; lower interface opacity makes text more sensitive to the background.',
      blurLabel: 'Gaussian blur',
      blurHint: 'Softens busy photos and videos.',
      brightnessLabel: 'Brightness',
      brightnessHint: 'Lower values raise contrast for text above it.',
      surfaceLabel: 'Interface opacity',
      surfaceHint: 'Lower values reveal more of the wallpaper; 0% makes the interface fully transparent.',
      controlOpacityLabel: 'Control opacity',
      controlOpacityHint: 'Relative to the interface: lower values blend controls into the interface; 100% keeps their original colors.',
      unitPx: 'px',
      unitPercent: '%',
      rotationTitle: 'Usage and rotation',
      rotationHint: 'Chooses which background shows now, and when it changes.',
      modeFixed: 'Fixed',
      modeInterval: 'Interval',
      modeClock: 'Schedule',
      modeFixedHint: 'Always show the selected background.',
      modeIntervalHint: 'Cycle through the rotation pool at a fixed interval.',
      modeClockHint: 'Switch to the background scheduled for each time point; before the first point, the last point of the day applies.',
      intervalLabel: 'Interval',
      intervalUnit: 'minutes',
      shuffleLabel: 'Shuffle order',
      shuffleHint: 'Reorder the pool each round.',
      poolLabel: 'Backgrounds in rotation',
      poolSummary: '{count} of {total} backgrounds rotate',
      poolEmpty: 'No background is in rotation. Turn on "In rotation" for at least one in the library.',
      switchNow: 'Switch now',
      scheduleTitle: 'Schedule',
      addTimePoint: 'Add time point',
      noRules: 'No time points yet.',
      atLabel: 'Time',
      pickBackground: 'Choose background',
      removeRule: 'Remove',
      resetTitle: 'Reset',
      resetHint: 'Removes every background, the rotation state, and the display settings.',
      resetAction: 'Restore defaults',
      resetConfirm: 'Delete all backgrounds and restore default settings?',
      resetCancel: 'Cancel',
      bannerStorage: 'Settings could not be saved: browser storage is unavailable or full, so these changes are lost on reload.',
      bannerMedia: 'A media file could not be loaded, maybe cleared by the browser. Choose the file again.',
      bannerVideo: 'This video may not play in this browser. MP4 (H.264) or WebM is recommended.',
      dismiss: 'Got it',
      deleteActiveWarn: 'Deleting switches to "{name}".',
      deleteRuleWarn: '{n} time points use it.',
      deleteLastWarn: 'No background will remain.',
      colorPicker: 'Color picker',
      colorHex: 'Hex color value',
      editorNew: 'Add background',
      editorEdit: 'Edit background',
      close: 'Close',
      nameLabel: 'Name',
      namePlaceholder: 'e.g. Seaside at dusk',
      typeLabel: 'Type',
      typeColor: 'Solid color',
      typeImage: 'Image',
      typeVideo: 'Video',
      colorLabel: 'Color',
      fileLabel: 'Media',
      chooseFile: 'Choose file',
      replaceFile: 'Replace file',
      noFile: 'No file chosen',
      fileHintImage: 'PNG, JPEG, WebP, GIF, or AVIF that the browser can decode.',
      fileHintVideo: 'MP4 (H.264) or WebM recommended; it plays muted and loops.',
      fitLabel: 'Fit',
      fitCover: 'Crop to fill',
      fitContain: 'Fit whole',
      fitFill: 'Stretch',
      fitTile: 'Tile',
      previewLabel: 'Preview',
      save: 'Save',
      saving: 'Saving…',
      cancel: 'Cancel',
      errorName: 'Enter a name.',
      errorFile: 'Choose an image or video file.',
      errorType: 'The file type does not match the background type.',
      errorStorage: 'Saving failed: browser storage is unavailable or full.',
      errorSave: 'Saving failed. Try again.',
      warningVideo: 'This video may not play in this browser. MP4 (H.264) or WebM is recommended.',
      sizeLabel: 'Size',
      unknown: 'Untitled',
      enabled: 'Enabled',
      disabled: 'Off',
    }

    const ja = {
      panel: '背景',
      pageTitle: '背景',
      pageIntro: '画面全体の背面に壁紙を敷きます。単色・画像・ループ再生の無音動画に対応します。',
      enable: '背景を有効にする',
      enableHint: 'オフにすると元の画面に戻ります。',
      activeTitle: '現在の背景',
      activeNone: '利用できる背景がありません',
      activeDisabled: '背景はオフです',
      activeEmptyHint: '下のライブラリで背景を追加し、選択してください。',
      activeFixed: 'この背景を固定で使用',
      activeInterval: '{n} 分ごとに切り替え中',
      activeClock: '時間表に従って切り替え',
      nextSwitch: '次回の切り替え：{when} · {name}',
      nextNoSwitchDisabled: '背景はオフのため切り替わりません',
      nextNoSwitchFixed: '固定モードでは切り替わりません',
      nextNoSwitchPool: 'ローテーション対象がありません',
      nextNoSwitchSchedule: '時間表が空です',
      libraryTitle: 'ライブラリ',
      libraryHint: '名前は識別用です。素材はこのブラウザー（このアドレス）に保存され、サイトデータを消すと失われます。',
      addBackground: '背景を追加',
      emptyLibrary: '背景がまだありません。画像・動画・単色を追加して壁紙にできます。',
      useNow: '使用する',
      useFixed: '固定して使う',
      inUse: '使用中',
      today: '今日',
      tomorrow: '明日',
      edit: '編集',
      remove: '削除',
      confirmRemove: '削除しますか？',
      rotateOn: 'ローテーションに参加',
      rotateOff: 'ローテーションに不参加',
      rotateHint: 'オンにすると定時ローテーションに入ります。時間帯モードは下の時間表を使います。',
      displayTitle: '表示効果',
      displayHint: '壁紙そのものに適用されます。界面の不透明度が低いほど文字が背景の影響を受けます。',
      blurLabel: 'ぼかし',
      blurHint: '情報量の多い写真をやわらかくします。',
      brightnessLabel: '明るさ',
      brightnessHint: '下げると手前の文字が読みやすくなります。',
      surfaceLabel: '界面の不透明度',
      surfaceHint: '低いほど壁紙が透けます。0% で界面は完全に透明になります。',
      controlOpacityLabel: 'コントロールの不透明度',
      controlOpacityHint: '界面に対する相対値です。低いほど界面の背景に近づき、100% で元の色になります。',
      unitPx: 'px',
      unitPercent: '%',
      rotationTitle: '使用とローテーション',
      rotationHint: 'いま表示する背景と、切り替えるタイミングを決めます。',
      modeFixed: '固定',
      modeInterval: '定時',
      modeClock: '時間帯',
      modeFixedHint: '選んだ背景を常に表示します。',
      modeIntervalHint: '参加中の背景を一定間隔で循環します。',
      modeClockHint: '各時刻になったら対応する背景に切り替えます。最初の時刻より前は前日最後の設定を使います。',
      intervalLabel: '切り替え間隔',
      intervalUnit: '分',
      shuffleLabel: 'ランダム順',
      shuffleHint: '1 周ごとに順序を入れ替えます。',
      poolLabel: 'ローテーション対象',
      poolSummary: '{total} 件中 {count} 件が対象',
      poolEmpty: '対象の背景がありません。ライブラリで「ローテーションに参加」をオンにしてください。',
      switchNow: '今すぐ切り替え',
      scheduleTitle: '時間表',
      addTimePoint: '時刻を追加',
      noRules: '時刻がまだありません。',
      atLabel: '時刻',
      pickBackground: '背景を選択',
      removeRule: '削除',
      resetTitle: 'リセット',
      resetHint: 'すべての背景・切り替え状態・表示設定を削除します。',
      resetAction: '既定に戻す',
      resetConfirm: 'すべての背景を削除して既定の設定に戻しますか？',
      resetCancel: 'キャンセル',
      bannerStorage: '設定を保存できませんでした。ブラウザーの保存領域が使えないか、空きがありません。再読み込みすると今回の変更は失われます。',
      bannerMedia: '素材を読み込めませんでした。ブラウザーに消去された可能性があります。ファイルを選び直してください。',
      bannerVideo: 'この動画は再生できない可能性があります。MP4（H.264）または WebM を推奨します。',
      dismiss: '了解',
      deleteActiveWarn: '削除すると「{name}」に切り替わります。',
      deleteRuleWarn: '{n} 件の時刻がこれを使っています。',
      deleteLastWarn: '削除すると背景がなくなります。',
      colorPicker: 'カラーピッカー',
      colorHex: '16 進数の色',
      editorNew: '背景を追加',
      editorEdit: '背景を編集',
      close: '閉じる',
      nameLabel: '名前',
      namePlaceholder: '例：夕暮れの海',
      typeLabel: '種類',
      typeColor: '単色',
      typeImage: '画像',
      typeVideo: '動画',
      colorLabel: '色',
      fileLabel: '素材',
      chooseFile: 'ファイルを選択',
      replaceFile: 'ファイルを変更',
      noFile: 'ファイル未選択',
      fileHintImage: 'PNG・JPEG・WebP・GIF・AVIF など、ブラウザーが表示できる形式。',
      fileHintVideo: 'MP4（H.264）または WebM を推奨。無音でループ再生します。',
      fitLabel: 'フィット',
      fitCover: '切り抜いて全体を覆う',
      fitContain: '全体を表示',
      fitFill: '引き伸ばす',
      fitTile: 'タイル状に繰り返す',
      previewLabel: 'プレビュー',
      save: '保存',
      saving: '保存中…',
      cancel: 'キャンセル',
      errorName: '名前を入力してください。',
      errorFile: '画像または動画ファイルを選択してください。',
      errorType: 'ファイルの種類が背景の種類と一致しません。',
      errorStorage: '保存できませんでした。ブラウザーの保存領域が使えないか、空きがありません。',
      errorSave: '保存に失敗しました。もう一度お試しください。',
      warningVideo: 'この動画は再生できない可能性があります。MP4（H.264）または WebM を推奨します。',
      sizeLabel: 'サイズ',
      unknown: '名称未設定',
      enabled: '有効',
      disabled: 'オフ',
    }

    /* ------------------------------------------------------------------ */
    /* Small utilities                                                     */
    /* ------------------------------------------------------------------ */

    const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

    const isHexColor = value => typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)

    const newId = () => {
      const bytes = new Uint8Array(8)
      if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
        globalThis.crypto.getRandomValues(bytes)
      } else {
        for (let index = 0; index < bytes.length; index++) bytes[index] = Math.floor(Math.random() * 256)
      }
      const suffix = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
      return `bg_${Date.now().toString(36)}_${suffix}`
    }

    const formatBytes = bytes => {
      if (!Number.isFinite(bytes) || bytes <= 0) return '—'
      if (bytes < 1024) return `${bytes} B`
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
      if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
      return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
    }

    const formatClock = timestamp => {
      if (!timestamp) return ''
      try {
        return new Date(timestamp).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
      } catch {
        return new Date(timestamp).toTimeString().slice(0, 5)
      }
    }

    /** Localized text with `{name}` placeholders. */
    const fill = (text, values) => {
      if (!values) return text
      return String(text).replace(/\{(\w+)\}/g, (whole, key) => (
        Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : whole
      ))
    }

    const timeToMinutes = value => {
      const match = /^(\d{1,2}):(\d{2})$/.exec(String(value == null ? '' : value))
      if (!match) return null
      const hours = Number(match[1])
      const minutes = Number(match[2])
      if (!Number.isFinite(hours) || !Number.isFinite(minutes) || hours > 23 || minutes > 59) return null
      return hours * 60 + minutes
    }

    const minutesToTime = total => {
      const minutes = ((total % 1440) + 1440) % 1440
      const hours = String(Math.floor(minutes / 60)).padStart(2, '0')
      return `${hours}:${String(minutes % 60).padStart(2, '0')}`
    }

    const shuffleIds = ids => {
      const copy = ids.slice()
      for (let index = copy.length - 1; index > 0; index--) {
        const swap = Math.floor(Math.random() * (index + 1))
        const value = copy[index]
        copy[index] = copy[swap]
        copy[swap] = value
      }
      return copy
    }

    /** Respect the document's reduced-motion preference for looping video. */
    const prefersReducedMotion = () => {
      try {
        return typeof window !== 'undefined'
          && typeof window.matchMedia === 'function'
          && window.matchMedia('(prefers-reduced-motion: reduce)').matches
      } catch {
        return false
      }
    }

    const titleCaseFit = fit => `fit${fit.charAt(0).toUpperCase()}${fit.slice(1)}`

    /* ------------------------------------------------------------------ */
    /* State shape                                                         */
    /* ------------------------------------------------------------------ */

    const defaultConfig = () => ({
      v: 1,
      enabled: true,
      backgrounds: [],
      activeId: null,
      rotation: {
        mode: 'fixed',
        intervalMinutes: 30,
        shuffle: false,
        cycle: [],
        cursor: 0,
        switchedAt: 0,
        rules: [],
      },
      display: { blur: 0, brightness: 100, surface: 72, controlOpacity: 100 },
    })

    const normalizeBackground = raw => {
      if (raw == null || typeof raw !== 'object') return null
      const type = TYPES.includes(raw.type) ? raw.type : 'color'
      const background = {
        id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
        name: typeof raw.name === 'string' ? raw.name.slice(0, 120) : '',
        type,
        fit: FITS.includes(raw.fit) ? raw.fit : 'cover',
        rotate: raw.rotate !== false,
        color: isHexColor(raw.color) ? raw.color : '#1f2833',
        assetId: typeof raw.assetId === 'string' ? raw.assetId : '',
        fileName: typeof raw.fileName === 'string' ? raw.fileName.slice(0, 260) : '',
        size: Number.isFinite(raw.size) ? raw.size : 0,
      }
      if (type === 'color' || background.assetId) return background
      return null
    }

    const normalizeConfig = raw => {
      const base = defaultConfig()
      if (raw == null || typeof raw !== 'object') return base
      const backgrounds = Array.isArray(raw.backgrounds)
        ? raw.backgrounds.map(normalizeBackground).filter(Boolean)
        : []
      const ids = backgrounds.map(background => background.id)
      const rotation = raw.rotation != null && typeof raw.rotation === 'object' ? raw.rotation : {}
      const display = raw.display != null && typeof raw.display === 'object' ? raw.display : {}
      const rules = Array.isArray(rotation.rules)
        ? rotation.rules
          .filter(rule => rule != null && typeof rule === 'object')
          .map(rule => ({
            id: typeof rule.id === 'string' && rule.id ? rule.id : newId(),
            at: timeToMinutes(rule.at) === null ? '08:00' : minutesToTime(timeToMinutes(rule.at)),
            backgroundId: ids.includes(rule.backgroundId) ? rule.backgroundId : (ids[0] || ''),
          }))
          .filter(rule => rule.backgroundId)
        : []
      return {
        v: 1,
        enabled: raw.enabled !== false,
        backgrounds,
        activeId: ids.includes(raw.activeId) ? raw.activeId : (ids[0] || null),
        rotation: {
          mode: ['fixed', 'interval', 'clock'].includes(rotation.mode) ? rotation.mode : 'fixed',
          intervalMinutes: clamp(Number(rotation.intervalMinutes) || 30, 1, 1440),
          shuffle: rotation.shuffle === true,
          cycle: Array.isArray(rotation.cycle) ? rotation.cycle.filter(id => ids.includes(id)) : [],
          cursor: Number.isFinite(rotation.cursor) ? Math.max(0, Math.floor(rotation.cursor)) : 0,
          switchedAt: Number.isFinite(rotation.switchedAt) ? rotation.switchedAt : 0,
          rules,
        },
        display: {
          blur: clamp(Number(display.blur) || 0, 0, 40),
          brightness: clamp(Number.isFinite(display.brightness) ? display.brightness : 100, 20, 100),
          surface: clamp(Number.isFinite(display.surface) ? display.surface : 72, 0, 100),
          controlOpacity: clamp(Number.isFinite(display.controlOpacity) ? display.controlOpacity : 100, 0, 100),
        },
      }
    }

    const readStoredConfig = () => {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY)
        if (!raw) return defaultConfig()
        return normalizeConfig(JSON.parse(raw))
      } catch (error) {
        console.warn('[better-background] could not read saved settings', error)
        return defaultConfig()
      }
    }

    const writeStoredConfig = config => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config))
        return true
      } catch (error) {
        console.warn('[better-background] could not save settings', error)
        return false
      }
    }

    /* ------------------------------------------------------------------ */
    /* Media store (IndexedDB blobs)                                       */
    /* ------------------------------------------------------------------ */

    const createMediaStore = () => {
      const urls = new Map()
      const pending = new Set()
      let database = null
      let broken = false
      let notify = () => {}

      const open = () => new Promise((resolve, reject) => {
        if (typeof globalThis.indexedDB === 'undefined') {
          reject(new Error('IndexedDB is unavailable'))
          return
        }
        const request = globalThis.indexedDB.open(DB_NAME, DB_VERSION)
        request.onupgradeneeded = () => {
          const db = request.result
          if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE)
        }
        request.onsuccess = () => { resolve(request.result) }
        request.onerror = () => { reject(request.error || new Error('IndexedDB open failed')) }
        request.onblocked = () => { reject(new Error('IndexedDB open blocked')) }
      })

      const requireDb = async () => {
        if (database) return database
        database = await open()
        return database
      }

      const run = (mode, work) => new Promise((resolve, reject) => {
        void (async () => {
          try {
            const db = await requireDb()
            const transaction = db.transaction(DB_STORE, mode)
            const store = transaction.objectStore(DB_STORE)
            const request = work(store)
            request.onsuccess = () => { resolve(request.result) }
            request.onerror = () => { reject(request.error || new Error('IndexedDB request failed')) }
          } catch (error) {
            reject(error)
          }
        })()
      })

      const api = {
        url(assetId) {
          return urls.get(assetId) || ''
        },
        ensure(assetId) {
          if (!assetId || broken) return
          if (urls.has(assetId) || pending.has(assetId)) return
          pending.add(assetId)
          run('readonly', store => store.get(assetId))
            .then(value => {
              pending.delete(assetId)
              if (!value || urls.has(assetId)) return
              urls.set(assetId, URL.createObjectURL(value))
              notify()
            })
            .catch(error => {
              pending.delete(assetId)
              console.warn('[better-background] could not load media', error)
            })
        },
        async put(assetId, blob) {
          await run('readwrite', store => store.put(blob, assetId))
          if (urls.has(assetId)) {
            URL.revokeObjectURL(urls.get(assetId))
            urls.delete(assetId)
          }
          pending.delete(assetId)
          api.ensure(assetId)
        },
        async remove(assetId) {
          if (!assetId) return
          const url = urls.get(assetId)
          if (url) {
            URL.revokeObjectURL(url)
            urls.delete(assetId)
          }
          pending.delete(assetId)
          try {
            await run('readwrite', store => store.delete(assetId))
          } catch (error) {
            console.warn('[better-background] could not delete media', error)
          }
        },
        setNotifier(listener) {
          notify = listener
        },
        dispose() {
          for (const url of urls.values()) URL.revokeObjectURL(url)
          urls.clear()
          pending.clear()
          try {
            if (database) database.close()
          } catch {
            /* an already closed handle is fine */
          }
          database = null
        },
        breakDown() {
          broken = true
        },
      }
      return api
    }

    /* ------------------------------------------------------------------ */
    /* Wallpaper layer                                                     */
    /* ------------------------------------------------------------------ */

    const imageStyleFor = (url, fit) => {
      const style = { backgroundImage: `url("${url}")` }
      if (fit === 'contain') {
        style.backgroundSize = 'contain'
        style.backgroundRepeat = 'no-repeat'
      } else if (fit === 'fill') {
        style.backgroundSize = '100% 100%'
        style.backgroundRepeat = 'no-repeat'
      } else if (fit === 'tile') {
        style.backgroundSize = 'auto'
        style.backgroundRepeat = 'repeat'
      } else {
        style.backgroundSize = 'cover'
        style.backgroundRepeat = 'no-repeat'
      }
      return style
    }

    const objectFitFor = fit => (fit === 'contain' || fit === 'fill' ? fit : 'cover')

    const playSafely = video => {
      try {
        const promise = video.play()
        if (promise && typeof promise.catch === 'function') promise.catch(() => {})
      } catch {
        /* a rejected autoplay is not fatal */
      }
    }

    const pauseMedia = element => {
      if (!element || element.tagName !== 'VIDEO') return
      try {
        element.pause()
      } catch {
        /* already detached */
      }
    }

    const createWallpaperLayer = options => {
      const onProblem = options && typeof options.onProblem === 'function' ? options.onProblem : () => {}
      let root = null
      let current = null
      let currentSignature = ''
      let display = { blur: 0, brightness: 100 }
      const nodes = new Set()

      /** Create the layer root, or put it back when something detached it. */
      const attach = () => {
        const body = typeof document === 'undefined' ? null : document.body
        if (!body) return root
        if (!root) {
          root = document.createElement('div')
          root.className = 'dbb-layer'
          root.setAttribute('aria-hidden', 'true')
        }
        if (root.parentNode !== body) {
          if (body.firstChild) body.insertBefore(root, body.firstChild)
          else body.appendChild(root)
        }
        return root
      }

      const applyDisplay = element => {
        if (!element) return
        const blur = Math.round(clamp(Number(display.blur) || 0, 0, 40))
        const brightness = clamp(Number(display.brightness) || 100, 20, 100) / 100
        element.style.filter = `blur(${blur}px) brightness(${brightness})`
        element.style.inset = blur > 0 ? `${-Math.round(blur * 3)}px` : '0px'
      }

      const createElementFor = background => {
        if (background.type === 'image' && background.url) {
          const element = document.createElement('div')
          element.className = 'dbb-layer-media'
          const style = imageStyleFor(background.url, background.fit)
          element.style.backgroundImage = style.backgroundImage
          element.style.backgroundSize = style.backgroundSize
          element.style.backgroundRepeat = style.backgroundRepeat
          return element
        }
        if (background.type === 'video' && background.url) {
          const element = document.createElement('video')
          element.className = 'dbb-layer-media dbb-layer-video'
          element.muted = true
          element.defaultMuted = true
          element.loop = true
          const still = prefersReducedMotion()
          element.autoplay = !still
          element.playsInline = true
          element.setAttribute('muted', '')
          element.setAttribute('playsinline', '')
          element.setAttribute('disablepictureinpicture', '')
          element.preload = still ? 'metadata' : 'auto'
          element.style.objectFit = objectFitFor(background.fit)
          element.src = background.url
          element.addEventListener('error', () => { onProblem('video') })
          if (!still) playSafely(element)
          return element
        }
        const element = document.createElement('div')
        element.className = 'dbb-layer-media'
        element.style.backgroundColor = background.color || '#1f2833'
        return element
      }

      const retire = element => {
        if (!element) return
        nodes.delete(element)
        element.classList.add('dbb-leave')
        window.setTimeout(() => {
          pauseMedia(element)
          if (element.parentNode) element.parentNode.removeChild(element)
          if (element.tagName === 'VIDEO') element.removeAttribute('src')
        }, FADE_MS + 120)
      }

      const clear = () => {
        currentSignature = ''
        current = null
        for (const node of Array.from(nodes)) {
          pauseMedia(node)
          if (node.parentNode) node.parentNode.removeChild(node)
        }
        nodes.clear()
        if (root && root.parentNode) root.parentNode.removeChild(root)
        root = null
      }

      /** Paint one background (or nothing) using the current display settings. */
      const update = (background, nextDisplay) => {
        if (nextDisplay) display = nextDisplay
        if (!background) {
          clear()
          return
        }
        attach()
        if (!root) return
        const signature = background.type === 'color'
          ? `color:${background.id}:${background.color}`
          : `${background.type}:${background.id}:${background.url}:${background.fit}`
        if (signature === currentSignature) {
          for (const node of nodes) applyDisplay(node)
          return
        }
        const element = createElementFor(background)
        element.classList.add('dbb-enter')
        applyDisplay(element)
        nodes.add(element)
        root.appendChild(element)
        const previous = current
        current = element
        currentSignature = signature
        let revealed = false
        let painted = false
        const paint = () => {
          if (painted) return
          painted = true
          if (!nodes.has(element)) return
          element.classList.add('is-ready')
          for (const node of Array.from(nodes)) {
            if (node !== element) retire(node)
          }
          if (previous && previous !== element) pauseMedia(previous)
        }
        const reveal = () => {
          if (revealed) return
          revealed = true
          // A window that is not presenting frames (hidden at boot, minimized)
          // never runs the frame callback, so a timer backs it up.
          window.requestAnimationFrame(paint)
          window.setTimeout(paint, 64)
        }
        if (background.type === 'image') {
          const probe = new window.Image()
          probe.onload = reveal
          probe.onerror = reveal
          probe.src = background.url
          window.setTimeout(reveal, 3000)
        } else if (background.type === 'video') {
          element.addEventListener('loadeddata', reveal, { once: true })
          window.setTimeout(reveal, 2600)
        } else {
          reveal()
        }
      }

      const handleVisibility = () => {
        if (!current || current.tagName !== 'VIDEO') return
        if (document.hidden) current.pause()
        else playSafely(current)
      }

      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', handleVisibility)
      }

      return {
        update,
        clear,
        /** Put a live wallpaper back on the page after a detach; false when idle. */
        ensure() {
          if (!current) return false
          attach()
          return root !== null
        },
        dispose() {
          if (typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', handleVisibility)
          }
          clear()
        },
      }
    }

    /* ------------------------------------------------------------------ */
    /* Interface transparency                                              */
    /* ------------------------------------------------------------------ */

    const createSurfaceTokens = ctx => {
      /**
       * Controls paint with their own aliases, independent of the two interface
       * tokens. Leaving those aliases opaque while the interface fades makes
       * bubbles, code blocks and input boxes punch through the wallpaper. Mixing
       * each alias against `transparent` by the control opacity makes it
       * relative to the interface underneath: at 0% a control simply shows the
       * interface background instead of the bare wallpaper.
       *
       * Each row is [alias, light base, dark base], taken from the installed
       * DSH design-platform palette. Bases stay as `var()` references so a
       * theme that redefines the static palette keeps its colors.
       */
      const CONTROL_SURFACES = [
        ['--dsw-alias-bg-layer-1', 'var(--dsw-static-neutral-bluish-00)', 'var(--dsw-static-neutral-bluish-875)'],
        ['--dsw-alias-bg-layer-2', 'var(--dsw-static-neutral-bluish-00)', 'var(--dsw-static-neutral-bluish-850)'],
        ['--dsw-alias-bg-layer-3', 'var(--dsw-static-neutral-bluish-00)', 'var(--dsw-static-neutral-bluish-800)'],
        ['--dsw-alias-bg-overlay', 'var(--dsw-static-neutral-bluish-150)', 'var(--dsw-static-neutral-bluish-700)'],
        ['--dsw-alias-bg-document-preview', 'var(--dsw-static-neutral-bluish-100)', 'var(--dsw-static-neutral-bluish-950)'],
        ['--dsw-alias-bg-module-platform', 'var(--dsw-static-neutral-bluish-60)', 'var(--dsw-static-neutral-bluish-800)'],
        ['--dsw-alias-card-fill', 'var(--dsw-static-neutral-50)', 'var(--dsw-static-neutral-850)'],
        ['--dsw-alias-card-fill-hover', 'var(--dsw-static-neutral-100)', 'var(--dsw-static-neutral-800)'],
        ['--dsw-alias-markdown-code-block', 'var(--dsw-static-neutral-bluish-50)', 'var(--dsw-static-neutral-bluish-900)'],
        ['--dsw-alias-markdown-code-block-banner', 'var(--dsw-static-neutral-bluish-50)', 'var(--dsw-static-neutral-bluish-850)'],
        ['--dsw-alias-markdown-code-segment-selected', 'var(--dsw-static-neutral-bluish-00)', 'var(--dsw-static-neutral-bluish-800)'],
        ['--dsw-alias-markdown-code-segment-unselected', 'var(--dsw-static-neutral-bluish-75)', 'var(--dsw-static-neutral-bluish-900)'],
        ['--dsw-alias-markdown-inline-code', 'var(--dsw-static-neutral-50)', 'var(--dsw-static-neutral-800)'],
        ['--dsw-specific-bubble', 'var(--dsw-static-deepseek-50)', 'var(--dsw-static-neutral-bluish-850)'],
        ['--dsw-specific-bubble-highlight', 'var(--dsw-static-deepseek-200)', 'var(--dsw-static-neutral-bluish-750)'],
        ['--dsw-specific-input-major', 'var(--dsw-static-neutral-bluish-00)', 'var(--dsw-static-neutral-bluish-850)'],
        ['--dsw-specific-selector', 'var(--dsw-static-neutral-bluish-60)', 'var(--dsw-static-neutral-bluish-800)'],
        ['--dsw-specific-tip', 'var(--dsw-static-neutral-bluish-60)', 'var(--dsw-static-neutral-bluish-800)'],
        ['--dsw-specific-menu', 'rgba(252, 253, 254, 0.7)', 'rgba(48, 49, 54, 0.64)'],
        ['--dsw-menu-surface-fill', 'rgba(252, 253, 254, 0.7)', 'rgba(48, 49, 54, 0.64)'],
        ['--dsw-alias-menu-group-header-fill', 'rgba(248, 249, 250, 0.94)', 'rgba(48, 49, 54, 0.94)'],
        ['--dsw-alias-button-elevated-fill', 'var(--dsw-static-neutral-bluish-00)', 'var(--dsw-static-neutral-bluish-750)'],
        ['--dsw-alias-button-floating-fill', 'var(--dsw-static-neutral-bluish-00)', 'var(--dsw-static-neutral-bluish-850)'],
        ['--dsw-alias-toast-bg', 'var(--dsw-static-neutral-bluish-800)', 'var(--dsw-static-neutral-bluish-750)'],
        ['--dsw-alias-tooltip-bg', 'var(--dsw-static-neutral-bluish-850)', 'var(--dsw-static-neutral-bluish-750)'],
        ['--dsw-alias-hovercard-bg', 'var(--dsw-static-neutral-bluish-850)', 'var(--dsw-static-neutral-bluish-850)'],
        ['--dsw-specific-sidebar-nav-item-active', 'var(--dsw-static-neutral-bluish-100)', 'var(--dsw-static-neutral-bluish-750)'],
      ]
      const mix = (color, alpha) => `color-mix(in srgb, ${color} ${alpha}%, transparent)`
      const tokensFor = (alpha, controlAlpha) => {
        const tokens = {
          '--dsw-alias-bg-base': {
            light: mix('var(--dsw-static-neutral-bluish-00)', alpha),
            dark: mix('var(--dsw-static-neutral-bluish-950)', alpha),
          },
          '--dsw-specific-sidebar-fill': {
            light: mix('var(--dsw-static-neutral-bluish-50)', alpha),
            dark: mix('var(--dsw-static-neutral-bluish-900)', alpha),
          },
        }
        for (const [name, light, dark] of CONTROL_SURFACES) {
          tokens[name] = { light: mix(light, controlAlpha), dark: mix(dark, controlAlpha) }
        }
        return tokens
      }

      let disposeLayer = null
      let fallbackStyle = null
      let appliedKey = ''
      let wanted = null
      let viaFallback = false

      /** The theme service, once its providing fiber is active. */
      const service = () => {
        try {
          const theme = ctx.get('theme')
          return theme && typeof theme.overrideTokens === 'function' ? theme : null
        } catch (error) {
          return null
        }
      }

      const removeFallback = () => {
        if (fallbackStyle && fallbackStyle.parentNode) fallbackStyle.parentNode.removeChild(fallbackStyle)
        fallbackStyle = null
      }

      const release = () => {
        if (disposeLayer) {
          disposeLayer()
          disposeLayer = null
        }
        removeFallback()
      }

      /**
       * Last-resort surface override. `!important` is what makes it usable at
       * all: the host theme presenter writes the authoritative token values as
       * inline styles on `body`, and only a stylesheet `!important` declaration
       * outranks those.
       */
      const applyFallback = tokens => {
        removeFallback()
        if (typeof document === 'undefined' || !document.head) return
        const declarations = mode => Object.keys(tokens)
          .map(name => `${name}:${tokens[name][mode]} !important`)
          .join(';')
        const style = document.createElement('style')
        style.setAttribute('data-dbb', 'surface')
        style.textContent = [
          `body{${declarations('light')}}`,
          `body[data-ds-dark-theme]{${declarations('dark')}}`,
        ].join('\n')
        document.head.appendChild(style)
        fallbackStyle = style
      }

      /** Stack one layer through the theme service; false when it is absent. */
      const stackOnTheme = tokens => {
        const theme = service()
        if (!theme) return false
        try {
          disposeLayer = theme.overrideTokens(TOKEN_SOURCE, tokens)
          return true
        } catch (error) {
          disposeLayer = null
          console.warn('[better-background] token override failed', error)
          return false
        }
      }

      const apply = (enabled, surface, controlOpacity) => {
        const alpha = Math.round(clamp(Number.isFinite(Number(surface)) ? Number(surface) : 72, 0, 100))
        const control = Math.round(clamp(Number.isFinite(Number(controlOpacity)) ? Number(controlOpacity) : 100, 0, 100))
        const key = enabled ? `on:${alpha}:${control}` : 'off'
        wanted = { enabled: enabled === true, alpha, control }
        if (key === appliedKey) return
        release()
        appliedKey = key
        viaFallback = false
        if (!enabled) return
        const tokens = tokensFor(alpha, control)
        if (stackOnTheme(tokens)) return
        applyFallback(tokens)
        viaFallback = true
      }

      /**
       * Re-stack the current layer once the theme service exists. Activation
       * order between this plugin and the theme owner is not fixed, and the
       * fallback only exists to cover the gap before it starts.
       */
      const retry = () => {
        if (!viaFallback || !wanted || !wanted.enabled) return false
        if (!service()) return false
        const tokens = tokensFor(wanted.alpha, wanted.control)
        release()
        viaFallback = false
        if (stackOnTheme(tokens)) return true
        applyFallback(tokens)
        viaFallback = true
        return false
      }

      return {
        apply,
        retry,
        isFallback: () => viaFallback,
        dispose() {
          release()
          appliedKey = ''
          wanted = null
          viaFallback = false
        },
      }
    }

    /* ------------------------------------------------------------------ */
    /* Rotation                                                            */
    /* ------------------------------------------------------------------ */

    const rotationPool = config => config.backgrounds
      .filter(background => background.rotate !== false)
      .map(background => background.id)

    const fallbackId = config => {
      const ids = config.backgrounds.map(background => background.id)
      return ids.includes(config.activeId) ? config.activeId : (ids[0] || null)
    }

    /**
     * Resolve which background is current and when the next automatic change is.
     * Timed rotation advances (and rewrites) the persisted cursor here, so a
     * reload resumes the cycle where it stopped instead of restarting it.
     */
    const resolveActive = (config, now) => {
      if (!config.backgrounds.length) return { activeId: null, nextSwitchAt: null, nextId: null }
      const timestamp = now.getTime()
      const ids = config.backgrounds.map(background => background.id)
      const mode = config.rotation.mode
      if (mode === 'clock') {
        const rules = config.rotation.rules
          .filter(rule => timeToMinutes(rule.at) !== null && ids.includes(rule.backgroundId))
          .slice()
          .sort((left, right) => timeToMinutes(left.at) - timeToMinutes(right.at))
        if (!rules.length) return { activeId: fallbackId(config), nextSwitchAt: null, nextId: null }
        const dayMinutes = now.getHours() * 60 + now.getMinutes()
        let chosen = rules[rules.length - 1]
        let upcoming = null
        for (const rule of rules) {
          const at = timeToMinutes(rule.at)
          if (at <= dayMinutes) chosen = rule
          else if (upcoming === null || at < timeToMinutes(upcoming.at)) upcoming = rule
        }
        const nextAt = timeToMinutes((upcoming || rules[0]).at)
        const moment = new Date(now)
        if (upcoming === null && dayMinutes >= nextAt) moment.setDate(moment.getDate() + 1)
        moment.setHours(Math.floor(nextAt / 60), nextAt % 60, 0, 0)
        return {
          activeId: chosen.backgroundId,
          nextSwitchAt: moment.getTime(),
          nextId: (upcoming || rules[0]).backgroundId,
        }
      }
      if (mode === 'interval') {
        const pool = rotationPool(config)
        if (!pool.length) return { activeId: fallbackId(config), nextSwitchAt: null, nextId: null }
        const rotation = config.rotation
        const cycleValid = rotation.cycle.length === pool.length
          && rotation.cycle.every(id => pool.indexOf(id) !== -1)
        if (!cycleValid) {
          rotation.cycle = rotation.shuffle ? shuffleIds(pool) : pool.slice()
          rotation.cursor = 0
          rotation.switchedAt = timestamp
        }
        const interval = clamp(Number(rotation.intervalMinutes) || 30, 1, 1440) * 60000
        let switchedAt = Number(rotation.switchedAt)
        if (!Number.isFinite(switchedAt) || switchedAt <= 0 || switchedAt > timestamp + interval) {
          switchedAt = timestamp
          rotation.switchedAt = timestamp
        }
        if (timestamp - switchedAt >= interval) {
          const steps = Math.floor((timestamp - switchedAt) / interval)
          switchedAt += steps * interval
          rotation.switchedAt = switchedAt
          for (let step = 0; step < Math.min(steps, rotation.cycle.length); step++) {
            rotation.cursor += 1
            if (rotation.cursor >= rotation.cycle.length) {
              rotation.cursor = 0
              if (rotation.shuffle) rotation.cycle = shuffleIds(pool)
            }
          }
        }
        return {
          activeId: rotation.cycle[rotation.cursor] || pool[0],
          nextSwitchAt: switchedAt + interval,
          nextId: rotation.cycle[(rotation.cursor + 1) % rotation.cycle.length] || pool[0],
        }
      }
      return { activeId: fallbackId(config), nextSwitchAt: null, nextId: null }
    }

    /* ------------------------------------------------------------------ */
    /* Controller                                                          */
    /* ------------------------------------------------------------------ */

    const createController = media => {
      let config = readStoredConfig()
      let snapshot = null
      let counter = 0
      let problem = ''
      let saveTimer = 0
      const listeners = new Set()

      const persistSoon = () => {
        if (saveTimer) return
        saveTimer = window.setTimeout(() => {
          saveTimer = 0
          if (!writeStoredConfig(config)) {
            problem = 'storage'
            refresh('problem')
          }
        }, 160)
      }

      const persistNow = () => {
        if (saveTimer) {
          window.clearTimeout(saveTimer)
          saveTimer = 0
        }
        if (writeStoredConfig(config)) return true
        problem = 'storage'
        refresh('problem')
        return false
      }

      const collectMediaUrls = () => {
        const urls = {}
        for (const background of config.backgrounds) {
          if (!background.assetId) continue
          media.ensure(background.assetId)
          const url = media.url(background.assetId)
          if (url) urls[background.assetId] = url
        }
        return urls
      }

      const sameUrls = (left, right) => {
        const leftKeys = Object.keys(left)
        if (leftKeys.length !== Object.keys(right).length) return false
        return leftKeys.every(key => left[key] === right[key])
      }

      /**
       * Recompute the active background, media URLs, and the next switch time.
       * `force` marks a caller that changed the config object in place; a periodic
       * tick returns the previous snapshot untouched when nothing moved.
       */
      const refresh = (reason, force) => {
        const before = JSON.stringify(config.rotation)
        const resolved = resolveActive(config, new Date())
        const mutated = JSON.stringify(config.rotation) !== before
        if (resolved.activeId && resolved.activeId !== config.activeId) config.activeId = resolved.activeId
        const mediaUrls = collectMediaUrls()
        const previous = snapshot
        const changed = force === true || previous === null
          || previous.activeId !== resolved.activeId
          || previous.nextSwitchAt !== resolved.nextSwitchAt
          || previous.problem !== problem
          || !sameUrls(previous.mediaUrls, mediaUrls)
        if (!changed) return previous
        snapshot = {
          version: ++counter,
          config,
          activeId: resolved.activeId,
          activeBackground: config.backgrounds.find(background => background.id === resolved.activeId) || null,
          nextSwitchAt: resolved.nextSwitchAt,
          nextBackground: config.backgrounds.find(background => background.id === resolved.nextId) || null,
          mediaUrls,
          now: Date.now(),
          problem,
        }
        if (mutated) persistSoon()
        for (const listener of Array.from(listeners)) {
          try {
            listener()
          } catch (error) {
            console.warn('[better-background] listener failed', error)
          }
        }
        void reason
        return snapshot
      }

      const store = {
        getSnapshot() {
          if (!snapshot) refresh('init', true)
          return snapshot
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
      }

      const setProblem = next => {
        if (problem === next) return
        problem = next
        refresh('problem')
      }

      const mutation = work => {
        work(config)
        refresh('mutation', true)
        persistSoon()
        return snapshot
      }

      media.setNotifier(() => { refresh('media') })

      const actions = {
        setEnabled(enabled) {
          mutation(draft => { draft.enabled = enabled === true })
        },
        setDisplay(patch) {
          mutation(draft => {
            const display = draft.display
            if (patch.blur !== undefined) display.blur = Math.round(clamp(Number(patch.blur) || 0, 0, 40))
            if (patch.brightness !== undefined) display.brightness = Math.round(clamp(Number(patch.brightness) || 100, 20, 100))
            if (patch.surface !== undefined) {
              display.surface = Math.round(clamp(Number.isFinite(Number(patch.surface)) ? Number(patch.surface) : 72, 0, 100))
            }
            if (patch.controlOpacity !== undefined) {
              display.controlOpacity = Math.round(clamp(Number.isFinite(Number(patch.controlOpacity)) ? Number(patch.controlOpacity) : 100, 0, 100))
            }
          })
        },
        setMode(mode) {
          if (!['fixed', 'interval', 'clock'].includes(mode)) return
          mutation(draft => {
            draft.rotation.mode = mode
            draft.rotation.switchedAt = 0
            if (mode === 'clock' && draft.rotation.rules.length === 0 && draft.backgrounds.length) {
              draft.rotation.rules = [
                { id: newId(), at: '08:00', backgroundId: draft.backgrounds[0].id },
                { id: newId(), at: '20:00', backgroundId: draft.backgrounds[draft.backgrounds.length - 1].id },
              ]
            }
          })
        },
        setIntervalMinutes(minutes) {
          mutation(draft => {
            draft.rotation.intervalMinutes = Math.round(clamp(Number(minutes) || 30, 1, 1440))
            draft.rotation.switchedAt = 0
          })
        },
        setShuffle(shuffle) {
          mutation(draft => {
            draft.rotation.shuffle = shuffle === true
            draft.rotation.cycle = []
            draft.rotation.cursor = 0
            draft.rotation.switchedAt = 0
          })
        },
        setActive(id) {
          if (!config.backgrounds.some(background => background.id === id)) return
          mutation(draft => {
            draft.activeId = id
            draft.rotation.mode = 'fixed'
          })
        },
        setRotate(id, rotate) {
          mutation(draft => {
            const background = draft.backgrounds.find(item => item.id === id)
            if (!background) return
            background.rotate = rotate === true
            draft.rotation.cycle = []
            draft.rotation.cursor = 0
          })
        },
        /** Step timed rotation once, for users who do not want to wait for the interval. */
        advance() {
          mutation(draft => {
            if (draft.rotation.mode !== 'interval') return
            const pool = rotationPool(draft)
            if (pool.length < 2) return
            const rotation = draft.rotation
            const cycleValid = rotation.cycle.length === pool.length
              && rotation.cycle.every(id => pool.indexOf(id) !== -1)
            if (!cycleValid) {
              rotation.cycle = rotation.shuffle ? shuffleIds(pool) : pool.slice()
              rotation.cursor = 0
            }
            rotation.cursor = (rotation.cursor + 1) % rotation.cycle.length
            rotation.switchedAt = Date.now()
          })
        },
        addRule() {
          mutation(draft => {
            if (!draft.backgrounds.length) return
            const used = draft.rotation.rules.map(rule => timeToMinutes(rule.at) || 0)
            let at = 8 * 60
            while (used.indexOf(at) !== -1 && at < 24 * 60) at += 60
            if (at >= 24 * 60) at = 0
            draft.rotation.rules.push({
              id: newId(),
              at: minutesToTime(at),
              backgroundId: draft.backgrounds[0].id,
            })
          })
        },
        updateRule(id, patch) {
          mutation(draft => {
            const rule = draft.rotation.rules.find(item => item.id === id)
            if (!rule) return
            const at = timeToMinutes(patch.at)
            if (patch.at !== undefined && at !== null) rule.at = minutesToTime(at)
            if (patch.backgroundId !== undefined
              && draft.backgrounds.some(background => background.id === patch.backgroundId)) {
              rule.backgroundId = patch.backgroundId
            }
          })
        },
        removeRule(id) {
          mutation(draft => {
            draft.rotation.rules = draft.rotation.rules.filter(rule => rule.id !== id)
          })
        },
        async saveBackground(draft, file) {
          const background = {
            id: draft.id || newId(),
            name: String(draft.name || '').trim().slice(0, 120),
            type: TYPES.includes(draft.type) ? draft.type : 'color',
            fit: FITS.includes(draft.fit) ? draft.fit : 'cover',
            rotate: draft.rotate !== false,
            color: isHexColor(draft.color) ? draft.color : '#1f2833',
            assetId: draft.assetId || '',
            fileName: draft.fileName || '',
            size: Number.isFinite(draft.size) ? draft.size : 0,
          }
          if (file) {
            const assetId = newId()
            try {
              await media.put(assetId, file.blob)
            } catch (error) {
              console.warn('[better-background] could not store media', error)
              media.breakDown()
              return { ok: false, code: 'storage' }
            }
            if (background.assetId && background.assetId !== assetId) await media.remove(background.assetId)
            background.assetId = assetId
            background.fileName = file.name || ''
            background.size = Number(file.size) || 0
          }
          if (background.type !== 'color' && !background.assetId) return { ok: false, code: 'file' }
          const exists = config.backgrounds.some(item => item.id === background.id)
          config.backgrounds = exists
            ? config.backgrounds.map(item => (item.id === background.id ? background : item))
            : config.backgrounds.concat([background])
          if (!config.activeId || !config.backgrounds.some(item => item.id === config.activeId)) {
            config.activeId = background.id
          }
          config.rotation.rules = config.rotation.rules.map(rule => (
            config.backgrounds.some(item => item.id === rule.backgroundId)
              ? rule
              : { ...rule, backgroundId: background.id }
          ))
          config.rotation.cycle = []
          config.rotation.cursor = 0
          refresh('save', true)
          if (!persistNow()) return { ok: false, code: 'storage' }
          return { ok: true, id: background.id }
        },
        async deleteBackground(id) {
          const target = config.backgrounds.find(background => background.id === id)
          if (!target) return
          const remaining = config.backgrounds.filter(background => background.id !== id)
          if (target.assetId && !remaining.some(background => background.assetId === target.assetId)) {
            await media.remove(target.assetId)
          }
          config.backgrounds = remaining
          config.rotation.rules = config.rotation.rules.filter(rule => rule.backgroundId !== id)
          config.rotation.cycle = []
          config.rotation.cursor = 0
          if (config.activeId === id) config.activeId = remaining[0] ? remaining[0].id : null
          refresh('delete', true)
          persistNow()
        },
        async resetAll() {
          for (const background of config.backgrounds) {
            if (background.assetId) await media.remove(background.assetId)
          }
          config = defaultConfig()
          refresh('reset', true)
          persistNow()
        },
        clearProblem() {
          setProblem('')
        },
      }

      refresh('create', true)

      return {
        store,
        actions,
        refresh,
        setProblem,
        dispose() {
          if (saveTimer) window.clearTimeout(saveTimer)
          listeners.clear()
        },
      }
    }

    /* ------------------------------------------------------------------ */
    /* Styles                                                              */
    /* ------------------------------------------------------------------ */

    const STYLE_TEXT = `
.dbb-layer{position:fixed;inset:0;z-index:-1;overflow:hidden;pointer-events:none;background:transparent;}
/* DSH squares every corner of the Windows frame except the content column's
   top-left. Over a transparent interface that radius leaves a wallpaper-filled
   notch, so drop it only while a background is actually painted. */
html[data-windows-titlebar][data-dbb-background='on'] [style*='grid-template-columns']{--dsh-windows-content-radius:0px !important;}
html[data-windows-titlebar][data-dbb-background='on'] [class*='centerCol']{border-radius:0 !important;}
.dbb-layer-media{position:absolute;inset:0;background-position:center center;background-repeat:no-repeat;background-size:cover;transition:opacity ${FADE_MS}ms ease;opacity:1;will-change:opacity,filter;}
.dbb-layer-media.dbb-layer-video{width:100%;height:100%;object-fit:cover;display:block;}
.dbb-layer-media.dbb-enter{opacity:0;}
.dbb-layer-media.dbb-enter.is-ready{opacity:1;}
.dbb-layer-media.dbb-leave{opacity:0;}

.dbb-section{display:flex;flex-direction:column;gap:20px;box-sizing:border-box;padding:4px 0 8px;color:var(--dsw-alias-label-primary);font-family:inherit;}
.dbb-section-intro{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);}
.dbb-shell{display:flex;flex-direction:column;gap:16px;min-width:0;box-sizing:border-box;}
.dbb-switchrow{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:2px 2px 0;}
.dbb-switchrow-text{display:flex;flex-direction:column;gap:2px;min-width:0;}
.dbb-switchrow-title{font-size:14px;line-height:22px;font-weight:500;}
.dbb-switchrow-desc{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);}

.dbb-card{box-sizing:border-box;display:flex;flex-direction:column;gap:12px;padding:14px 16px 16px;border:0.5px solid var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l4));border-radius:var(--dsw-radius-md, 12px);background:var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-2));}
.dbb-card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;}
.dbb-card-title{margin:0;font-size:14px;font-weight:500;line-height:22px;}
.dbb-hint{margin:2px 0 0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);}
.dbb-card-actions{flex:none;display:flex;align-items:center;gap:8px;}

.dbb-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;box-sizing:border-box;height:32px;padding:0 14px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md, 12px);background:var(--dsw-alias-button-elevated-fill);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:1;cursor:pointer;white-space:nowrap;transition:background 120ms ease,color 120ms ease,border-color 120ms ease;}
.dbb-btn:hover{background:var(--dsw-alias-button-floating-hover);}
.dbb-btn:focus-visible{outline:2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));outline-offset:2px;}
.dbb-btn[disabled]{opacity:.5;cursor:default;}
.dbb-btn.is-primary{border-color:transparent;background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-inverted);}
.dbb-btn.is-primary:hover{background:var(--dsw-alias-button-primary-hover);}
.dbb-btn.is-ghost{border-color:transparent;background:transparent;color:var(--dsw-alias-label-secondary);}
.dbb-btn.is-ghost:hover{background:var(--dsw-alias-interactive-bg-hover);}
.dbb-btn.is-danger{color:var(--dsw-alias-state-error-primary);}
.dbb-btn.is-small{height:26px;padding:0 9px;font-size:12px;}

.dbb-switch{position:relative;flex:none;width:36px;height:20px;padding:0;border:none;border-radius:10px;background:var(--dsw-alias-border-l4);cursor:pointer;transition:background 140ms ease;}
.dbb-switch:focus-visible{outline:2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));outline-offset:2px;}
.dbb-switch[aria-checked='true']{background:var(--dsw-alias-button-primary-fill);}
.dbb-switch[disabled]{opacity:.5;cursor:default;}
.dbb-switch-thumb{position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-switch-thumb, #fff);box-shadow:0 1px 2px rgba(15,23,42,.28);transition:transform 140ms ease;}
.dbb-switch[aria-checked='true'] .dbb-switch-thumb{transform:translateX(16px);}

.dbb-active{display:flex;align-items:center;gap:16px;}
.dbb-active-preview{position:relative;flex:none;width:216px;height:122px;border-radius:var(--dsw-radius-md, 12px);overflow:hidden;background:var(--dsw-alias-bg-layer-3);}
.dbb-active-info{min-width:0;display:flex;flex-direction:column;gap:4px;}
.dbb-active-name{font-size:14px;font-weight:500;line-height:20px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.dbb-meta{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);}

.dbb-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;}
.dbb-empty{display:flex;flex-direction:column;align-items:center;gap:10px;padding:22px 16px;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm, 8px);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px;text-align:center;}
.dbb-tile{display:flex;flex-direction:column;min-width:0;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md, 12px);overflow:hidden;background:var(--dsw-alias-bg-layer-1);}
.dbb-tile.is-active{border-color:var(--dsw-alias-border-selected);box-shadow:inset 0 0 0 1px var(--dsw-alias-border-selected);}
.dbb-thumb{position:relative;aspect-ratio:16/9;overflow:hidden;background:var(--dsw-alias-bg-layer-3);}
.dbb-thumb-media{position:absolute;inset:0;background-position:center center;background-repeat:no-repeat;background-size:cover;display:block;width:100%;height:100%;object-fit:cover;}
.dbb-thumb-badge{position:absolute;left:8px;top:8px;display:inline-flex;align-items:center;height:20px;padding:0 7px;border-radius:6px;background:var(--dsw-alias-bg-mask-3);color:var(--dsw-alias-label-on-color);font-size:11px;line-height:1;}
.dbb-thumb-play{position:absolute;right:8px;bottom:8px;display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;background:var(--dsw-alias-bg-mask-3);color:var(--dsw-alias-label-on-color);}
.dbb-tile-body{display:flex;flex-direction:column;gap:6px;padding:10px 12px 12px;min-width:0;}
.dbb-tile-title{font-size:13px;font-weight:500;line-height:18px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.dbb-tile-meta{font-size:11.5px;line-height:16px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.dbb-tile-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}
.dbb-tile-rotate{display:flex;align-items:center;gap:6px;margin-top:2px;font-size:11.5px;color:var(--dsw-alias-label-secondary);cursor:pointer;}

.dbb-banner{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px 10px 14px;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md, 12px);background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-label-primary);font-size:12.5px;line-height:18px;}
.dbb-banner-text{min-width:0;}
.dbb-confirm{display:flex;flex-direction:column;gap:8px;padding:8px 0 2px;}
.dbb-confirm-text{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);}
.dbb-confirm-actions{display:flex;align-items:center;gap:6px;}
@media (prefers-reduced-motion: reduce){.dbb-layer-media{transition:none;}}

.dbb-rows{display:flex;flex-direction:column;gap:14px;}
.dbb-row{display:grid;grid-template-columns:150px minmax(0,1fr) 62px;align-items:center;gap:12px;}
.dbb-row-label{display:flex;flex-direction:column;gap:2px;min-width:0;}
.dbb-row-name{font-size:13px;line-height:18px;}
.dbb-row-hint{font-size:11.5px;line-height:16px;color:var(--dsw-alias-label-tertiary);}
.dbb-range{width:100%;height:20px;accent-color:var(--dsw-alias-brand-primary);background:transparent;cursor:pointer;}
.dbb-range:focus-visible{outline:2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));outline-offset:2px;border-radius:4px;}
.dbb-row-value{font-size:12px;line-height:18px;text-align:right;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;}

.dbb-seg{display:inline-flex;gap:2px;padding:2px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm, 8px);background:var(--dsw-alias-bg-layer-3);}
.dbb-seg button{height:26px;padding:0 12px;border:none;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12.5px;cursor:pointer;white-space:nowrap;}
.dbb-seg button[aria-pressed='true']{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);box-shadow:0 1px 2px rgba(15,23,42,.12);}
.dbb-seg button:focus-visible{outline:2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));outline-offset:1px;}

.dbb-inline{display:flex;align-items:center;gap:10px;flex-wrap:wrap;}
.dbb-inline-label{font-size:13px;line-height:18px;color:var(--dsw-alias-label-secondary);}
.dbb-number{box-sizing:border-box;width:76px;height:30px;padding:0 8px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm, 8px);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;}
.dbb-select{box-sizing:border-box;height:32px;max-width:100%;padding:0 26px 0 10px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm, 8px);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;}
.dbb-select:focus-visible,.dbb-number:focus-visible,.dbb-text:focus-visible,.dbb-time:focus-visible{outline:2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));outline-offset:1px;}
.dbb-text{box-sizing:border-box;width:100%;height:32px;padding:0 10px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm, 8px);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;}

.dbb-schedule{display:flex;flex-direction:column;gap:8px;}
.dbb-schedule-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
.dbb-schedule-row .dbb-select{flex:1 1 150px;min-width:0;}
.dbb-time{box-sizing:border-box;height:32px;padding:0 8px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm, 8px);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;}
.dbb-note{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);}

.dbb-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:2px 2px 8px;}
.dbb-foot-text{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);}
.dbb-foot-actions{display:flex;align-items:center;gap:8px;}

.dbb-editor-card{display:flex;flex-direction:column;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-lg, 16px);background:var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-2));}
.dbb-editor{display:flex;flex-direction:column;min-width:0;}
.dbb-editor-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px 6px;}
.dbb-editor-title{margin:0;font-size:14px;font-weight:500;line-height:22px;}
.dbb-editor-body{display:flex;flex-direction:column;gap:14px;padding:6px 16px 10px;}
.dbb-editor-foot{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:10px 16px 14px;border-top:0.5px solid var(--dsw-alias-border-l1);}
.dbb-icon-btn{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:none;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;}
.dbb-icon-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}
.dbb-icon-btn:focus-visible{outline:2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));outline-offset:2px;}
.dbb-field{display:flex;flex-direction:column;gap:6px;}
.dbb-field-label{font-size:12.5px;line-height:18px;color:var(--dsw-alias-label-secondary);}
.dbb-field-row{display:flex;align-items:center;justify-content:space-between;gap:12px;}
.dbb-color{display:flex;align-items:center;gap:8px;}
.dbb-color input[type='color']{box-sizing:border-box;flex:none;width:42px;height:30px;padding:0;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm, 8px);background:var(--dsw-alias-bg-layer-2);cursor:pointer;}
.dbb-file{display:flex;align-items:center;gap:10px;flex-wrap:wrap;}
.dbb-file-name{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.dbb-preview{position:relative;width:100%;aspect-ratio:16/9;border-radius:var(--dsw-radius-md, 12px);overflow:hidden;background:var(--dsw-alias-bg-layer-3);border:0.5px solid var(--dsw-alias-border-l2);}
.dbb-preview-media{position:absolute;inset:0;background-position:center center;background-repeat:no-repeat;background-size:cover;display:block;width:100%;height:100%;object-fit:cover;}
.dbb-error{display:flex;align-items:flex-start;gap:6px;padding:8px 10px;border-radius:var(--dsw-radius-sm, 8px);background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent);color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px;}
.dbb-hidden{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0;}

@media (max-width: 720px){
  .dbb-row{grid-template-columns:1fr;gap:6px;}
  .dbb-row-value{text-align:left;}
  .dbb-active{flex-direction:column;align-items:stretch;}
  .dbb-active-preview{width:100%;height:auto;aspect-ratio:16/9;}
}
`

    /* ------------------------------------------------------------------ */
    /* Shared view helpers                                                 */
    /* ------------------------------------------------------------------ */

    const Switch = ({ checked, onChange, label, disabled }) => h('button', {
      type: 'button',
      role: 'switch',
      'aria-checked': checked ? 'true' : 'false',
      'aria-label': label,
      className: 'dbb-switch',
      disabled: disabled === true,
      onClick: () => { if (!disabled) onChange(!checked) },
    }, h('span', { className: 'dbb-switch-thumb', 'aria-hidden': 'true' }))

    const Segmented = ({ value, options, onChange, label }) => h('div', {
      className: 'dbb-seg',
      role: 'group',
      'aria-label': label,
    }, options.map(option => h('button', {
      key: option.value,
      type: 'button',
      'aria-pressed': option.value === value ? 'true' : 'false',
      onClick: () => { onChange(option.value) },
    }, option.label)))

    const SliderRow = ({ name, hint, value, min, max, step, suffix, onChange }) => h('div', { className: 'dbb-row' },
      h('div', { className: 'dbb-row-label' },
        h('span', { className: 'dbb-row-name' }, name),
        hint ? h('span', { className: 'dbb-row-hint' }, hint) : null),
      h('input', {
        className: 'dbb-range',
        type: 'range',
        min,
        max,
        step: step || 1,
        value,
        'aria-label': name,
        onChange: event => { onChange(Number(event.target.value)) },
      }),
      h('span', { className: 'dbb-row-value' }, `${value}${suffix || ''}`))

    const PlayGlyph = () => h('svg', {
      viewBox: '0 0 16 16',
      width: 10,
      height: 10,
      'aria-hidden': 'true',
      focusable: 'false',
    }, h('path', { d: 'M5 3.2v9.6L13 8 5 3.2Z', fill: 'currentColor' }))

    /** One background rendered into a preview box, honoring fit, blur, and brightness. */
    const MediaBox = ({ background, url, display, className, live }) => {
      const fit = background.fit || 'cover'
      const blur = display && display.blur ? Math.round(display.blur * 0.55) : 0
      const brightness = clamp(Number(display && display.brightness) || 100, 20, 100) / 100
      const mediaStyle = {
        filter: `blur(${blur}px) brightness(${brightness})`,
        inset: blur > 0 ? `${-blur}px` : '0px',
      }
      let media = null
      if (background.type === 'image' && url) {
        const style = imageStyleFor(url, fit)
        media = h('div', { className: 'dbb-preview-media', style: { ...style, ...mediaStyle } })
      } else if (background.type === 'video' && url) {
        media = h('video', {
          className: 'dbb-preview-media',
          src: url,
          muted: true,
          loop: true,
          autoPlay: live === true && !prefersReducedMotion(),
          playsInline: true,
          preload: live === true ? 'auto' : 'metadata',
          'aria-hidden': 'true',
          style: { objectFit: objectFitFor(fit), ...mediaStyle },
        })
      } else {
        media = h('div', {
          className: 'dbb-preview-media',
          style: { backgroundColor: background.color || '#1f2833', ...mediaStyle },
        })
      }
      return h('div', { className: className || 'dbb-preview', 'aria-hidden': 'true' }, media)
    }

    /* ------------------------------------------------------------------ */
    /* Background tile                                                     */
    /* ------------------------------------------------------------------ */

    const BackgroundTile = ({ item, url, active, deleteHint, t, onUse, onEdit, onDelete, onRotate }) => {
      const [confirming, setConfirming] = useState(false)
      const typeLabel = item.type === 'color' ? t('typeColor') : item.type === 'image' ? t('typeImage') : t('typeVideo')
      const fitLabel = t(titleCaseFit(item.fit))
      let thumb = null
      if (item.type === 'video' && url) {
        thumb = h('video', {
          className: 'dbb-thumb-media',
          src: url,
          muted: true,
          loop: false,
          playsInline: true,
          preload: 'metadata',
          'aria-hidden': 'true',
        })
      } else if (item.type === 'image' && url) {
        thumb = h('div', { className: 'dbb-thumb-media', style: imageStyleFor(url, 'cover') })
      } else {
        thumb = h('div', { className: 'dbb-thumb-media', style: { backgroundColor: item.color || '#1f2833' } })
      }
      return h('div', { className: `dbb-tile${active ? ' is-active' : ''}` },
        h('div', { className: 'dbb-thumb' },
          thumb,
          active ? h('span', { className: 'dbb-thumb-badge' }, t('inUse')) : null,
          item.type === 'video' ? h('span', { className: 'dbb-thumb-play' }, h(PlayGlyph)) : null),
        h('div', { className: 'dbb-tile-body' },
          h('div', { className: 'dbb-tile-title', title: item.name }, item.name || t('unknown')),
          h('div', { className: 'dbb-tile-meta' }, `${typeLabel} · ${fitLabel}`),
          confirming
            ? h('div', { className: 'dbb-confirm' },
              h('p', { className: 'dbb-confirm-text' }, deleteHint || t('confirmRemove')),
              h('div', { className: 'dbb-confirm-actions' },
                h('button', {
                  type: 'button',
                  className: 'dbb-btn is-small is-danger',
                  onClick: () => {
                    setConfirming(false)
                    onDelete()
                  },
                }, t('remove')),
                h('button', {
                  type: 'button',
                  className: 'dbb-btn is-small',
                  onClick: () => { setConfirming(false) },
                }, t('cancel'))))
            : h('div', { className: 'dbb-tile-actions' },
              onUse && !active
                ? h('button', { type: 'button', className: 'dbb-btn is-small', onClick: onUse }, t('useFixed'))
                : null,
              h('button', { type: 'button', className: 'dbb-btn is-small is-ghost', onClick: onEdit }, t('edit')),
              h('button', {
                type: 'button',
                className: 'dbb-btn is-small is-ghost is-danger',
                onClick: () => { setConfirming(true) },
              }, t('remove'))),
          h('label', { className: 'dbb-tile-rotate' },
            h(Switch, {
              checked: item.rotate !== false,
              onChange: value => { onRotate(value) },
              label: item.rotate !== false ? t('rotateOn') : t('rotateOff'),
            }),
            h('span', null, item.rotate !== false ? t('rotateOn') : t('rotateOff')))))
    }

    /* ------------------------------------------------------------------ */
    /* Editor dialog                                                       */
    /* ------------------------------------------------------------------ */

    const emptyDraft = () => ({
      id: '',
      name: '',
      type: 'image',
      fit: 'cover',
      rotate: true,
      color: '#1f2833',
      assetId: '',
      fileName: '',
      size: 0,
    })

    const BackgroundEditor = ({ t, background, mediaUrl, onClose, onSave }) => {
      const editorRef = useRef(null)
      const fileRef = useRef(null)
      const nameId = useId()
      const [draft, setDraft] = useState(() => (background ? { ...emptyDraft(), ...background } : emptyDraft()))
      const [file, setFile] = useState(null)
      const [error, setError] = useState('')
      const [saving, setSaving] = useState(false)
      const [localUrl, setLocalUrl] = useState('')

      useEffect(() => {
        if (editorRef.current && typeof editorRef.current.scrollIntoView === 'function') {
          editorRef.current.scrollIntoView({ block: 'nearest' })
        }
      }, [])

      useEffect(() => {
        if (!file) {
          setLocalUrl('')
          return undefined
        }
        const url = URL.createObjectURL(file.blob)
        setLocalUrl(url)
        return () => { URL.revokeObjectURL(url) }
      }, [file])

      const hasMedia = Boolean(file) || (Boolean(draft.assetId)
        && (background === null || background === undefined || background.type === draft.type))
      const previewUrl = file ? localUrl : (mediaUrl || '')
      const previewBackground = draft
      const needsMedia = draft.type !== 'color'

      const pickFile = () => { if (fileRef.current) fileRef.current.click() }

      const onFileChosen = event => {
        const chosen = event.target.files && event.target.files[0]
        event.target.value = ''
        if (!chosen) return
        const wanted = draft.type === 'video' ? 'video/' : 'image/'
        if (chosen.type && !chosen.type.startsWith(wanted)) {
          setError(t('errorType'))
          return
        }
        setError('')
        setFile({ blob: chosen, name: chosen.name || '', size: chosen.size || 0 })
        if (!draft.name) {
          const base = String(chosen.name || '').replace(/\.[^.]+$/, '')
          setDraft(current => ({ ...current, name: base }))
        }
      }

      const submit = async () => {
        if (saving) return
        const name = String(draft.name || '').trim()
        if (!name) {
          setError(t('errorName'))
          return
        }
        if (needsMedia && !hasMedia) {
          setError(t('errorFile'))
          return
        }
        setSaving(true)
        setError('')
        try {
          const result = await onSave({
            ...draft,
            name,
            fileName: file ? file.name : draft.fileName,
            size: file ? file.size : draft.size,
          }, file)
          if (!result || !result.ok) {
            setError(result && result.code === 'storage' ? t('errorStorage') : t('errorSave'))
            setSaving(false)
            return
          }
          onClose()
        } catch (caught) {
          console.warn('[better-background] save failed', caught)
          setError(t('errorSave'))
          setSaving(false)
        }
      }

      const typeOptions = [
        { value: 'color', label: t('typeColor') },
        { value: 'image', label: t('typeImage') },
        { value: 'video', label: t('typeVideo') },
      ]
      const fitOptions = [
        { value: 'cover', label: t('fitCover') },
        { value: 'contain', label: t('fitContain') },
        { value: 'fill', label: t('fitFill') },
        { value: 'tile', label: t('fitTile') },
      ]

      return h('section', {
        ref: editorRef,
        className: 'dbb-editor-card',
        'data-dbb-editor': 'true',
        'aria-label': background ? t('editorEdit') : t('editorNew'),
      }, h('div', { className: 'dbb-editor' },
        h('div', { className: 'dbb-editor-head' },
          h('h3', { className: 'dbb-editor-title' }, background ? t('editorEdit') : t('editorNew')),
          h('button', {
            type: 'button',
            className: 'dbb-icon-btn',
            onClick: onClose,
            'aria-label': t('close'),
          }, h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, 'aria-hidden': 'true' },
            h('path', {
              d: 'M4 4l8 8M12 4l-8 8',
              stroke: 'currentColor',
              strokeWidth: 1.5,
              strokeLinecap: 'round',
            })))),
        h('div', { className: 'dbb-editor-body' },
          h('div', { className: 'dbb-field' },
            h('label', { className: 'dbb-field-label', htmlFor: nameId }, t('nameLabel')),
            h('input', {
              id: nameId,
              className: 'dbb-text',
              type: 'text',
              value: draft.name,
              maxLength: 120,
              placeholder: t('namePlaceholder'),
              onChange: event => { setDraft(current => ({ ...current, name: event.target.value })) },
            })),
          h('div', { className: 'dbb-field' },
            h('span', { className: 'dbb-field-label' }, t('typeLabel')),
            h(Segmented, {
              value: draft.type,
              options: typeOptions,
              label: t('typeLabel'),
              onChange: value => {
                setError('')
                setDraft(current => ({ ...current, type: value }))
              },
            })),
          draft.type === 'color'
            ? h('div', { className: 'dbb-field' },
              h('span', { className: 'dbb-field-label' }, t('colorLabel')),
              h('div', { className: 'dbb-color' },
                h('input', {
                  type: 'color',
                  value: isHexColor(draft.color) ? draft.color : '#1f2833',
                  'aria-label': t('colorPicker'),
                  onChange: event => { setDraft(current => ({ ...current, color: event.target.value })) },
                }),
                h('input', {
                  className: 'dbb-text',
                  type: 'text',
                  value: draft.color,
                  spellCheck: false,
                  'aria-label': t('colorHex'),
                  onChange: event => {
                    const value = event.target.value
                    setDraft(current => ({ ...current, color: value }))
                  },
                  onBlur: () => {
                    setDraft(current => ({ ...current, color: isHexColor(current.color) ? current.color : '#1f2833' }))
                  },
                })))
            : h('div', { className: 'dbb-field' },
              h('span', { className: 'dbb-field-label' }, t('fileLabel')),
              h('div', { className: 'dbb-file' },
                h('button', { type: 'button', className: 'dbb-btn', onClick: pickFile },
                  hasMedia ? t('replaceFile') : t('chooseFile')),
                h('span', { className: 'dbb-file-name' },
                  file
                    ? `${file.name} · ${formatBytes(file.size)}`
                    : draft.fileName ? `${draft.fileName} · ${formatBytes(draft.size)}` : t('noFile')),
                h('input', {
                  ref: fileRef,
                  className: 'dbb-hidden',
                  type: 'file',
                  accept: draft.type === 'video' ? 'video/*' : 'image/*',
                  tabIndex: -1,
                  onChange: onFileChosen,
                })),
              h('p', { className: 'dbb-note' }, draft.type === 'video' ? t('fileHintVideo') : t('fileHintImage'))),
          h('div', { className: 'dbb-field' },
            h('span', { className: 'dbb-field-label' }, t('fitLabel')),
            h(Segmented, {
              value: draft.fit,
              options: fitOptions,
              label: t('fitLabel'),
              onChange: value => { setDraft(current => ({ ...current, fit: value })) },
            })),
          h('div', { className: 'dbb-field-row' },
            h('div', { className: 'dbb-row-label' },
              h('span', { className: 'dbb-row-name' }, t('rotateOn')),
              h('span', { className: 'dbb-row-hint' }, t('rotateHint'))),
            h(Switch, {
              checked: draft.rotate !== false,
              label: t('rotateOn'),
              onChange: value => { setDraft(current => ({ ...current, rotate: value })) },
            })),
          h('div', { className: 'dbb-field' },
            h('span', { className: 'dbb-field-label' }, t('previewLabel')),
            h(MediaBox, {
              background: previewBackground,
              url: previewUrl,
              display: { blur: 0, brightness: 100 },
              live: true,
            })),
          error ? h('div', { className: 'dbb-error', role: 'alert' }, error) : null),
        h('div', { className: 'dbb-editor-foot' },
          h('button', {
            type: 'button',
            className: 'dbb-btn',
            onClick: onClose,
            disabled: saving,
          }, t('cancel')),
          h('button', {
            type: 'button',
            className: 'dbb-btn is-primary',
            onClick: submit,
            disabled: saving,
          }, saving ? t('saving') : t('save')))))
    }

    /* ------------------------------------------------------------------ */
    /* The page                                                            */
    /* ------------------------------------------------------------------ */

    const BackgroundSection = props => {
      const { t, actions } = props
      const snapshot = props.useBetterBackground(value => value)
      const [editing, setEditing] = useState(null)
      const [confirmReset, setConfirmReset] = useState(false)

      const config = snapshot.config
      const backgrounds = config.backgrounds
      const active = snapshot.activeBackground
      const mediaUrls = snapshot.mediaUrls
      const activeUrl = active && active.assetId ? mediaUrls[active.assetId] || '' : ''
      const editingItem = editing && editing !== '__new__'
        ? backgrounds.find(item => item.id === editing) || null
        : null
      const closeEditor = useCallback(() => { setEditing(null) }, [])

      const modeOptions = [
        { value: 'fixed', label: t('modeFixed') },
        { value: 'interval', label: t('modeInterval') },
        { value: 'clock', label: t('modeClock') },
      ]
      const pool = backgrounds.filter(background => background.rotate !== false)

      const activeMeta = active
        ? `${active.type === 'color' ? t('typeColor') : active.type === 'image' ? t('typeImage') : t('typeVideo')} · ${t(titleCaseFit(active.fit))}`
        : ''

      const activeHint = !config.enabled
        ? t('activeDisabled')
        : !active
          ? t('activeNone')
          : config.rotation.mode === 'interval'
            ? fill(t('activeInterval'), { n: config.rotation.intervalMinutes })
            : config.rotation.mode === 'clock' ? t('activeClock') : t('activeFixed')

      const nextSwitchText = (() => {
        if (!config.enabled) return t('nextNoSwitchDisabled')
        if (!active) return t('activeNone')
        if (config.rotation.mode === 'fixed') return t('nextNoSwitchFixed')
        if (config.rotation.mode === 'interval' && pool.length === 0) return t('nextNoSwitchPool')
        if (config.rotation.mode === 'clock' && config.rotation.rules.length === 0) return t('nextNoSwitchSchedule')
        if (!snapshot.nextSwitchAt) return t('nextNoSwitchFixed')
        const moment = new Date(snapshot.nextSwitchAt)
        const today = new Date()
        const sameDay = moment.getFullYear() === today.getFullYear()
          && moment.getMonth() === today.getMonth()
          && moment.getDate() === today.getDate()
        const when = `${sameDay ? t('today') : t('tomorrow')} ${formatClock(snapshot.nextSwitchAt)}`
        const name = snapshot.nextBackground ? (snapshot.nextBackground.name || t('unknown')) : t('unknown')
        return fill(t('nextSwitch'), { when, name })
      })()

      const bannerText = snapshot.problem === 'storage'
        ? t('bannerStorage')
        : snapshot.problem === 'media'
          ? t('bannerMedia')
          : snapshot.problem === 'video' ? t('bannerVideo') : ''

      const emptyLibrary = h('div', { className: 'dbb-empty' },
        h('span', null, t('emptyLibrary')),
        h('button', {
          type: 'button',
          className: 'dbb-btn',
          onClick: () => { setEditing('__new__') },
        }, t('addBackground')))

      return h('div', { className: 'dbb-section' },
        h('p', { className: 'dbb-section-intro' }, t('pageIntro')),
        h('div', { className: 'dbb-shell' },
          h('div', { className: 'dbb-switchrow' },
            h('div', { className: 'dbb-switchrow-text' },
              h('span', { className: 'dbb-switchrow-title' }, t('enable')),
              h('span', { className: 'dbb-switchrow-desc' }, t('enableHint'))),
            h(Switch, {
              checked: config.enabled,
              label: t('enable'),
              onChange: value => { actions.setEnabled(value) },
            })),

          bannerText
            ? h('div', { className: 'dbb-banner', role: 'status' },
              h('span', { className: 'dbb-banner-text' }, bannerText),
              h('button', {
                type: 'button',
                className: 'dbb-btn is-small is-ghost',
                onClick: () => { actions.clearProblem() },
              }, t('dismiss')))
            : null,

          h('section', { className: 'dbb-card' },
            h('div', { className: 'dbb-card-head' },
              h('div', null,
                h('h2', { className: 'dbb-card-title' }, t('activeTitle')),
                h('p', { className: 'dbb-hint' }, activeHint))),
            active
              ? h('div', { className: 'dbb-active' },
                h(MediaBox, {
                  background: active,
                  url: activeUrl,
                  display: config.display,
                  className: 'dbb-active-preview',
                  live: true,
                }),
                h('div', { className: 'dbb-active-info' },
                  h('span', { className: 'dbb-active-name' }, active.name || t('unknown')),
                  h('span', { className: 'dbb-meta' }, activeMeta),
                  h('span', { className: 'dbb-meta' }, nextSwitchText)))
              : h('div', { className: 'dbb-empty' }, t('activeEmptyHint'))),

          h('section', { className: 'dbb-card' },
            h('div', { className: 'dbb-card-head' },
              h('div', null,
                h('h2', { className: 'dbb-card-title' }, t('libraryTitle')),
                h('p', { className: 'dbb-hint' }, t('libraryHint'))),
              h('div', { className: 'dbb-card-actions' },
                h('button', {
                  type: 'button',
                  className: 'dbb-btn is-primary',
                  onClick: () => { setEditing('__new__') },
                }, t('addBackground')))),
            backgrounds.length
              ? h('div', { className: 'dbb-grid' }, backgrounds.map(item => h(BackgroundTile, {
                key: item.id,
                item,
                url: item.assetId ? mediaUrls[item.assetId] || '' : '',
                active: active !== null && item.id === active.id,
                deleteHint: (() => {
                  const remaining = backgrounds.filter(other => other.id !== item.id)
                  const usedBy = config.rotation.rules.filter(rule => rule.backgroundId === item.id).length
                  const parts = []
                  if (active !== null && item.id === active.id) {
                    parts.push(remaining.length
                      ? fill(t('deleteActiveWarn'), { name: remaining[0].name || t('unknown') })
                      : t('deleteLastWarn'))
                  }
                  if (usedBy > 0) parts.push(fill(t('deleteRuleWarn'), { n: usedBy }))
                  return parts.join(' ')
                })(),
                t,
                onUse: () => { actions.setActive(item.id) },
                onEdit: () => { setEditing(item.id) },
                onDelete: () => { void actions.deleteBackground(item.id) },
                onRotate: value => { actions.setRotate(item.id, value) },
              })))
              : emptyLibrary),

          editing
            ? h(BackgroundEditor, {
              key: editing,
              t,
              background: editingItem,
              mediaUrl: editingItem && editingItem.assetId ? mediaUrls[editingItem.assetId] || '' : '',
              onClose: closeEditor,
              onSave: (draft, file) => actions.saveBackground(draft, file),
            })
            : null,

          h('section', { className: 'dbb-card' },
            h('div', { className: 'dbb-card-head' },
              h('div', null,
                h('h2', { className: 'dbb-card-title' }, t('displayTitle')),
                h('p', { className: 'dbb-hint' }, t('displayHint')))),
            h('div', { className: 'dbb-rows' },
              h(SliderRow, {
                name: t('blurLabel'),
                hint: t('blurHint'),
                value: config.display.blur,
                min: 0,
                max: 40,
                step: 1,
                suffix: t('unitPx'),
                onChange: value => { actions.setDisplay({ blur: value }) },
              }),
              h(SliderRow, {
                name: t('brightnessLabel'),
                hint: t('brightnessHint'),
                value: config.display.brightness,
                min: 20,
                max: 100,
                step: 1,
                suffix: t('unitPercent'),
                onChange: value => { actions.setDisplay({ brightness: value }) },
              }),
              h(SliderRow, {
                name: t('surfaceLabel'),
                hint: t('surfaceHint'),
                value: config.display.surface,
                min: 0,
                max: 100,
                step: 1,
                suffix: t('unitPercent'),
                onChange: value => { actions.setDisplay({ surface: value }) },
              }),
              h(SliderRow, {
                name: t('controlOpacityLabel'),
                hint: t('controlOpacityHint'),
                value: config.display.controlOpacity,
                min: 0,
                max: 100,
                step: 1,
                suffix: t('unitPercent'),
                onChange: value => { actions.setDisplay({ controlOpacity: value }) },
              }))),

          h('section', { className: 'dbb-card' },
            h('div', { className: 'dbb-card-head' },
              h('div', null,
                h('h2', { className: 'dbb-card-title' }, t('rotationTitle')),
                h('p', { className: 'dbb-hint' }, t('rotationHint')))),
            h('div', { className: 'dbb-inline' },
              h(Segmented, {
                value: config.rotation.mode,
                options: modeOptions,
                label: t('rotationTitle'),
                onChange: value => { actions.setMode(value) },
              })),
            h('p', { className: 'dbb-note' }, config.rotation.mode === 'interval'
              ? t('modeIntervalHint')
              : config.rotation.mode === 'clock' ? t('modeClockHint') : t('modeFixedHint')),
            config.rotation.mode === 'interval'
              ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
                h('div', { className: 'dbb-inline' },
                  h('span', { className: 'dbb-inline-label' }, t('intervalLabel')),
                  h('input', {
                    className: 'dbb-number',
                    type: 'number',
                    min: 1,
                    max: 1440,
                    value: config.rotation.intervalMinutes,
                    'aria-label': t('intervalLabel'),
                    onChange: event => { actions.setIntervalMinutes(Number(event.target.value)) },
                  }),
                  h('span', { className: 'dbb-inline-label' }, t('intervalUnit')),
                  h('span', { style: { flex: '1 1 24px' } }),
                  h('div', { className: 'dbb-row-label' },
                    h('span', { className: 'dbb-row-name' }, t('shuffleLabel')),
                    h('span', { className: 'dbb-row-hint' }, t('shuffleHint'))),
                  h(Switch, {
                    checked: config.rotation.shuffle,
                    label: t('shuffleLabel'),
                    onChange: value => { actions.setShuffle(value) },
                  })),
                h('p', { className: 'dbb-note' }, pool.length
                  ? fill(t('poolSummary'), { count: pool.length, total: backgrounds.length })
                  : t('poolEmpty')),
                pool.length > 1
                  ? h('div', null,
                    h('button', {
                      type: 'button',
                      className: 'dbb-btn',
                      onClick: () => { actions.advance() },
                    }, t('switchNow')))
                  : null)
              : null,
            config.rotation.mode === 'clock'
              ? h('div', { className: 'dbb-schedule' },
                h('span', { className: 'dbb-field-label' }, t('scheduleTitle')),
                !backgrounds.length || !config.rotation.rules.length
                  ? h('p', { className: 'dbb-note' }, t('noRules'))
                  : config.rotation.rules.map(rule => h('div', { key: rule.id, className: 'dbb-schedule-row' },
                    h('input', {
                      className: 'dbb-time',
                      type: 'time',
                      value: rule.at,
                      'aria-label': t('atLabel'),
                      onChange: event => { actions.updateRule(rule.id, { at: event.target.value }) },
                    }),
                    h('select', {
                      className: 'dbb-select',
                      value: rule.backgroundId,
                      'aria-label': t('pickBackground'),
                      onChange: event => { actions.updateRule(rule.id, { backgroundId: event.target.value }) },
                    }, backgrounds.map(item => h('option', { key: item.id, value: item.id }, item.name || t('unknown')))),
                    h('button', {
                      type: 'button',
                      className: 'dbb-btn is-small is-ghost is-danger',
                      onClick: () => { actions.removeRule(rule.id) },
                    }, t('removeRule')))),
                backgrounds.length
                  ? h('div', null,
                    h('button', {
                      type: 'button',
                      className: 'dbb-btn',
                      onClick: () => { actions.addRule() },
                    }, t('addTimePoint')))
                  : null)
              : null),

          h('footer', { className: 'dbb-foot' },
            h('span', { className: 'dbb-foot-text' }, confirmReset ? t('resetConfirm') : t('resetHint')),
            h('div', { className: 'dbb-foot-actions' },
              confirmReset
                ? h('button', {
                  type: 'button',
                  className: 'dbb-btn is-small is-danger',
                  onClick: () => {
                    setConfirmReset(false)
                    void actions.resetAll()
                  },
                }, t('resetAction'))
                : h('button', {
                  type: 'button',
                  className: 'dbb-btn is-ghost',
                  onClick: () => { setConfirmReset(true) },
                }, t('resetAction')),
              confirmReset
                ? h('button', {
                  type: 'button',
                  className: 'dbb-btn is-small',
                  onClick: () => { setConfirmReset(false) },
                }, t('resetCancel'))
                : null))))
    }

    /* ------------------------------------------------------------------ */
    /* Settings navigation glyph                                           */
    /* ------------------------------------------------------------------ */

    const SectionIcon = ({ size }) => {
      const edge = Number(size) || 18
      return h('svg', {
        width: edge,
        height: edge,
        viewBox: '0 0 20 20',
        fill: 'none',
        'aria-hidden': 'true',
        focusable: 'false',
      },
      h('rect', {
        x: 2.4,
        y: 3.6,
        width: 15.2,
        height: 12.8,
        rx: 2.6,
        stroke: 'currentColor',
        strokeWidth: 1.4,
      }),
      h('circle', { cx: 7.2, cy: 7.9, r: 1.4, fill: 'currentColor' }),
      h('path', {
        d: 'M3.6 13.8c2-2.4 3.6-3.6 5-3.6 1.3 0 2.4.9 3.5 2.3.9 1.2 1.9 2 3 2.5',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }))
    }

    /* ------------------------------------------------------------------ */
    /* Plugin entry                                                        */
    /* ------------------------------------------------------------------ */

    return {
      inject: ['slots', 'locale'],

      apply(ctx) {
        try {
          if (typeof document === 'undefined') return

          const media = createMediaStore()
          const controller = createController(media)
          const surfaces = createSurfaceTokens(ctx)

          const styleHost = document.createElement('style')
          styleHost.setAttribute('data-dbb', 'styles')
          styleHost.textContent = STYLE_TEXT
          document.head.appendChild(styleHost)

          const wallpaper = createWallpaperLayer({
            onProblem: kind => { controller.setProblem(kind === 'video' ? 'video' : 'media') },
          })

          let lastSurfaceKey = ''
          let lastActiveId = null
          let lastBackgroundOn = false

          /**
           * Publish whether a wallpaper is actually showing. DSH's Windows
           * content column keeps a 16px top-left radius; over a transparent
           * interface that corner exposes an ugly notch, so styles square it
           * only while a background is painted.
           */
          const setBackgroundState = on => {
            if (on === lastBackgroundOn) return
            lastBackgroundOn = on
            const root = typeof document === 'undefined' ? null : document.documentElement
            if (!root || typeof root.setAttribute !== 'function') return
            if (on) root.setAttribute('data-dbb-background', 'on')
            else if (typeof root.removeAttribute === 'function') root.removeAttribute('data-dbb-background')
          }

          /** Push the current state into the wallpaper layer and the theme tokens. */
          const sync = () => {
            const snapshot = controller.store.getSnapshot()
            const config = snapshot.config
            const enabled = config.enabled === true
            const active = enabled ? snapshot.activeBackground : null
            const url = active && active.assetId ? snapshot.mediaUrls[active.assetId] || '' : ''
            const activeId = active ? active.id : null
            if (activeId !== lastActiveId) {
              lastActiveId = activeId
              // A media complaint belongs to the background that raised it.
              if (snapshot.problem === 'video' || snapshot.problem === 'media') controller.setProblem('')
            }
            wallpaper.update(active
              ? {
                id: active.id,
                type: active.type,
                color: active.color,
                fit: active.fit,
                url,
              }
              : null, config.display)
            const backgroundOn = enabled && active !== null
            setBackgroundState(backgroundOn)
            const surfaceKey = backgroundOn
              ? `${config.display.surface}:${config.display.controlOpacity}`
              : 'off'
            if (surfaceKey !== lastSurfaceKey) {
              lastSurfaceKey = surfaceKey
              surfaces.apply(backgroundOn, config.display.surface, config.display.controlOpacity)
            }
          }

          const unsubscribe = controller.store.subscribe(sync)
          sync()

          /**
           * Startup repair pass. The first paint can happen before the shell
           * services or the page body exist, and the surface override can land
           * before the theme owner is active; both recover here without waiting
           * for the user to touch a control.
           */
          const heal = () => {
            try {
              surfaces.retry()
              wallpaper.ensure()
              sync()
            } catch (error) {
              console.warn('[better-background] startup repair failed', error)
            }
          }
          const record = () => {
            try {
              if (typeof document === 'undefined' || !document.querySelector) return
              const snapshot = controller.store.getSnapshot()
              window.localStorage.setItem(DIAG_KEY, JSON.stringify({
                at: Date.now(),
                surfaces: surfaces.isFallback() ? 'fallback' : 'theme',
                layer: document.querySelector('.dbb-layer') !== null,
                active: snapshot.activeId,
                urls: Object.keys(snapshot.mediaUrls).length,
                ready: document.readyState,
              }))
            } catch (error) {
              /* diagnostics are best effort and must not break the wallpaper */
            }
          }
          const healTimers = [0, 80, 300, 1000, 2500].map(delay => window.setTimeout(heal, delay))
          const diagTimers = [600, 3000].map(delay => window.setTimeout(record, delay))

          const timer = window.setInterval(() => {
            controller.refresh('tick')
            heal()
          }, TICK_MS)
          const onVisible = () => {
            if (document.hidden) return
            controller.refresh('visible')
            heal()
          }
          document.addEventListener('visibilitychange', onVisible)

          ctx.effect(() => () => {
            window.clearInterval(timer)
            for (const id of healTimers) window.clearTimeout(id)
            for (const id of diagTimers) window.clearTimeout(id)
            document.removeEventListener('visibilitychange', onVisible)
            setBackgroundState(false)
            unsubscribe()
            wallpaper.dispose()
            surfaces.dispose()
            controller.dispose()
            media.dispose()
            if (styleHost.parentNode) styleHost.parentNode.removeChild(styleHost)
          }, 'better-background: wallpaper, storage, and page')

          ctx.effect(() => ctx.locale.register(NS, { zh, en, ja }), 'better-background: dictionaries')
          const t = ctx.locale.bind(NS)

          ctx.slots.inject('settings.section', () => ctx.slots.register({
            name: 'settings.section',
            id: SECTION_ID,
            order: 25,
            label: () => t('panel'),
            locale: NS,
            inject: () => ({
              hooks: { betterBackground: controller.store },
              actions: controller.actions,
            }),
          }, BackgroundSection))

          ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
            name: 'settings.section.icon',
            id: SECTION_ID,
            label: () => t('panel'),
          }, SectionIcon))
        } catch (error) {
          console.error('[better-background] failed to start', error)
        }
      },
    }
  },
})
