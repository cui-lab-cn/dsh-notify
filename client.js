/**
 * Browser half of the notification bundle.
 *
 * Watches the Host's global Session signals and announces what a person who
 * stepped away from the window needs to know: a turn finished (or failed), an
 * approval request appeared, a question or plan review waits, and a reply is
 * still unread. Each announcement is an OS notification plus a chime; a
 * draggable unread card in `shell.overlay` counts the replies DSH already marks
 * as unseen, so it stays in step with the sidebar.
 *
 * Preferences live in the Host settings document (this bundle's Config fields),
 * edited by seven rows in Settings → General and shared by every browser of this
 * profile. A browser without the settings transport falls back to its own
 * storage instead of losing the notifications.
 */
window.__ModuleLoader__.load({
  id: '@cui-lab/dsh-notify',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Locale namespace of this bundle. */
    const NS = 'local.dshNotify'
    /** Loader entry id = Host settings namespace; must match cordis.patch.yml. */
    const HOST_NS = 'dsh-notify'
    /** Fallback preference store, used only without the settings transport. */
    const PREFS_KEY = 'dsh-notify.prefs.v1'
    /** Preferences of the previous (localStorage-only) plugin, migrated once. */
    const LEGACY_KEY = 'dsh-reply-notify.prefs.v1'
    /** The chosen custom sound, kept on this machine because it can be 1 MiB. */
    const AUDIO_KEY = 'dsh-notify.audio.v1'
    /** A repeated stop signal for one Session must not ping twice. */
    const DEDUPE_MS = 1500
    /** Bursts (a parent turn plus its subagents) share one chime. */
    const SOUND_GAP_MS = 2000
    const AUDIO_LIMIT_BYTES = 1024 * 1024
    const AUDIO_LIMIT_SECONDS = 5
    const AUDIO_EXTENSIONS = ['wav', 'mp3', 'ogg', 'm4a']

    const DEFAULT_PREFS = {
      master: true,
      completion: 'unfocused',
      approvals: true,
      pending: true,
      sound: 'default',
      hideTitle: false,
      unread: true,
      unreadPosition: '',
    }

    const dictionaries = {
      en: {
        ready: 'Reply finished',
        readyBody: '“{title}” finished replying',
        readyBodyHidden: 'A reply is ready',
        failed: 'Turn failed',
        failedBody: '“{title}” did not finish',
        failedBodyHidden: 'The turn did not finish',
        approval: 'Approval needed',
        approvalBody: '“{title}” is waiting for your approval',
        approvalBodyHidden: 'A tool is waiting for your approval',
        question: 'Waiting for you',
        questionBody: '“{title}” is waiting for your answer',
        questionBodyHidden: 'A conversation is waiting for your answer',
        planReview: 'Plan awaiting review',
        planReviewBody: '“{title}” has a plan for you to review',
        planReviewBodyHidden: 'A plan is waiting for your review',
        conversation: 'Conversation',
        subagent: 'Subagent · {title}',
        unreadOne: '“{title}” has a new reply',
        unreadOneHidden: 'A conversation has a new reply',
        unread: '{count} conversations have new replies',
        'master.title': 'Notifications',
        'master.desc': 'Desktop notifications and a chime when a conversation finishes or needs you',
        'master.more': 'More notification settings',
        'completion.title': 'When a conversation finishes',
        'completion.desc': 'Choose when a finished reply notifies you',
        'completion.never': 'Never',
        'completion.unfocused': 'Only when unfocused',
        'completion.always': 'Always',
        'approvals.title': 'Approval requests',
        'approvals.desc': 'Notify when a tool or action needs your approval',
        'pending.title': 'Pending questions',
        'pending.desc': 'Plan review, questions, or input that waits for you',
        'sound.title': 'Notification sound',
        'sound.desc': 'The chime played with each notification',
        'sound.off': 'Off',
        'sound.default': 'Default',
        'sound.custom': 'Custom',
        'sound.preview': 'Preview',
        'sound.format': 'Use a wav, mp3, ogg, or m4a file',
        'sound.size': 'The file must be 1 MB or smaller',
        'sound.duration': 'The sound must be 5 seconds or shorter',
        'sound.storeFailed': 'The file could not be stored on this machine',
        'hideTitle.title': 'Hide conversation titles',
        'hideTitle.desc': 'Show only “new reply”, not the conversation title',
        'indicator.title': 'Unread replies',
        'indicator.desc': 'Show a draggable card with unread replies in the corner',
        'indicator.drag': 'Drag to move',
        'card.close': 'Close',
        'card.more': '{count} more',
        'card.confirmBody': 'It stays hidden for this run. Restart DSH, or turn “Unread replies” off and on, to bring it back.',
        'card.cancel': 'Cancel',
        'card.confirm': 'Hide',
      },
      zh: {
        ready: '回复已完成',
        readyBody: '「{title}」已完成回复',
        readyBodyHidden: '有新回复',
        failed: '本轮出错',
        failedBody: '「{title}」本轮未完成',
        failedBodyHidden: '本轮未完成',
        approval: '需要你批准',
        approvalBody: '「{title}」正在等待你批准',
        approvalBodyHidden: '有工具在等待你批准',
        question: '需要你处理',
        questionBody: '「{title}」在等你回答',
        questionBodyHidden: '有对话在等你回答',
        planReview: '计划待审',
        planReviewBody: '「{title}」有计划待你审阅',
        planReviewBodyHidden: '有计划待你审阅',
        conversation: '对话',
        subagent: '子代理 · {title}',
        unreadOne: '「{title}」有新回复',
        unreadOneHidden: '有新回复',
        unread: '有 {count} 个对话收到新回复',
        'master.title': '通知提醒',
        'master.desc': '对话完成或需要你处理时，用桌面通知和提示音提醒你',
        'master.more': '更多通知提醒设置',
        'completion.title': '会话轮次完成通知',
        'completion.desc': '选择何时为对话完成提醒',
        'completion.never': '从不',
        'completion.unfocused': '仅在未聚焦时',
        'completion.always': '始终',
        'approvals.title': '权限请求通知',
        'approvals.desc': '需要你批准工具或操作时提醒',
        'pending.title': '待处理问题通知',
        'pending.desc': '计划审阅、提问、需要你选择或填写时提醒',
        'sound.title': '通知提示音',
        'sound.desc': '收到桌面或应用内通知时播放的提示音',
        'sound.off': '关闭',
        'sound.default': '默认',
        'sound.custom': '自定义',
        'sound.preview': '试听',
        'sound.format': '请选择 wav、mp3、ogg 或 m4a 文件',
        'sound.size': '文件不能超过 1 MB',
        'sound.duration': '提示音不能超过 5 秒',
        'sound.storeFailed': '无法把文件保存到本机',
        'hideTitle.title': '隐藏会话标题',
        'hideTitle.desc': '通知中只显示「有新回复」，不显示对话标题',
        'indicator.title': '未读提示',
        'indicator.desc': '在角落显示可拖动的未读回复卡片',
        'indicator.drag': '拖动可移动',
        'card.close': '关闭',
        'card.more': '还有 {count} 个',
        'card.confirmBody': '本次运行内不再显示；重启 DSH 或重新开启「未读提示」即可恢复。',
        'card.cancel': '取消',
        'card.confirm': '隐藏',
      },
      ja: {
        ready: '返信が完了しました',
        readyBody: '「{title}」の返信が完了しました',
        readyBodyHidden: '返信が届きました',
        failed: 'ターンが失敗しました',
        failedBody: '「{title}」は完了できませんでした',
        failedBodyHidden: 'ターンが完了しませんでした',
        approval: '承認が必要です',
        approvalBody: '「{title}」が承認を待っています',
        approvalBodyHidden: 'ツールが承認を待っています',
        question: '回答待ち',
        questionBody: '「{title}」が回答を待っています',
        questionBodyHidden: '会話が回答を待っています',
        planReview: 'プランの確認待ち',
        planReviewBody: '「{title}」に確認するプランがあります',
        planReviewBodyHidden: '確認待ちのプランがあります',
        conversation: '会話',
        subagent: 'サブエージェント · {title}',
        unreadOne: '「{title}」に新着の返信があります',
        unreadOneHidden: '会話に新着の返信があります',
        unread: '{count}件の会話に新着の返信があります',
        'master.title': '通知',
        'master.desc': '会話の完了時や対応が必要なときに、デスクトップ通知とチャイムで知らせます',
        'master.more': 'その他の通知設定',
        'completion.title': '会話の完了時',
        'completion.desc': '返信が完了したときの通知方法を選択します',
        'completion.never': '通知しない',
        'completion.unfocused': 'フォーカスがない場合のみ',
        'completion.always': '常に',
        'approvals.title': '承認のリクエスト',
        'approvals.desc': 'ツールや操作の承認が必要なときに通知します',
        'pending.title': '未回答の質問',
        'pending.desc': 'プランの確認、質問、入力待ちなど',
        'sound.title': '通知音',
        'sound.desc': '各通知で再生するチャイム',
        'sound.off': 'オフ',
        'sound.default': 'デフォルト',
        'sound.custom': 'カスタム',
        'sound.preview': 'プレビュー',
        'sound.format': 'wav、mp3、ogg、m4a ファイルを使用してください',
        'sound.size': 'ファイルサイズは 1 MB 以下にしてください',
        'sound.duration': 'サウンドは 5 秒以下にしてください',
        'sound.storeFailed': 'ファイルをこのマシンに保存できませんでした',
        'hideTitle.title': '会話のタイトルを隠す',
        'hideTitle.desc': '会話のタイトルではなく「新しい返信」のみを表示します',
        'indicator.title': '未読の表示',
        'indicator.desc': '未読の返信を、ドラッグで移動できるカードで表示します',
        'indicator.drag': 'ドラッグで移動',
        'card.close': '閉じる',
        'card.more': '他 {count} 件',
        'card.confirmBody': '今回の実行中は表示されません。DSH の再起動、または「未読の表示」を入れ直すと戻ります。',
        'card.cancel': 'キャンセル',
        'card.confirm': '隠す',
      },
      es: {
        ready: 'Respuesta completada',
        readyBody: '“{title}” ha terminado de responder',
        readyBodyHidden: 'Hay una respuesta lista',
        failed: 'Turno fallido',
        failedBody: '“{title}” no ha terminado',
        failedBodyHidden: 'El turno no ha terminado',
        approval: 'Se necesita aprobación',
        approvalBody: '“{title}” está esperando tu aprobación',
        approvalBodyHidden: 'Una herramienta está esperando tu aprobación',
        question: 'Esperando tu respuesta',
        questionBody: '“{title}” está esperando tu respuesta',
        questionBodyHidden: 'Una conversación está esperando tu respuesta',
        planReview: 'Plan pendiente de revisión',
        planReviewBody: '“{title}” tiene un plan para que lo revises',
        planReviewBodyHidden: 'Un plan está pendiente de tu revisión',
        conversation: 'Conversación',
        subagent: 'Subagente · {title}',
        unreadOne: '“{title}” tiene una respuesta nueva',
        unreadOneHidden: 'Una conversación tiene una respuesta nueva',
        unread: '{count} conversaciones tienen respuestas nuevas',
        'master.title': 'Notificaciones',
        'master.desc': 'Notificaciones de escritorio y un tono cuando una conversación termina o te necesita',
        'master.more': 'Más ajustes de notificaciones',
        'completion.title': 'Cuando termina una conversación',
        'completion.desc': 'Elige cuándo te avisa una respuesta terminada',
        'completion.never': 'Nunca',
        'completion.unfocused': 'Solo cuando no tiene el foco',
        'completion.always': 'Siempre',
        'approvals.title': 'Solicitudes de aprobación',
        'approvals.desc': 'Avisar cuando una herramienta o acción necesita tu aprobación',
        'pending.title': 'Preguntas pendientes',
        'pending.desc': 'Revisión de planes, preguntas o entradas que esperan por ti',
        'sound.title': 'Sonido de notificación',
        'sound.desc': 'El tono que se reproduce con cada notificación',
        'sound.off': 'Desactivado',
        'sound.default': 'Predeterminado',
        'sound.custom': 'Personalizado',
        'sound.preview': 'Probar',
        'sound.format': 'Usa un archivo wav, mp3, ogg o m4a',
        'sound.size': 'El archivo debe ser de 1 MB o menos',
        'sound.duration': 'El sonido debe durar 5 segundos o menos',
        'sound.storeFailed': 'No se pudo guardar el archivo en este equipo',
        'hideTitle.title': 'Ocultar títulos de conversaciones',
        'hideTitle.desc': 'Mostrar solo “respuesta nueva”, no el título de la conversación',
        'indicator.title': 'Respuestas sin leer',
        'indicator.desc': 'Muestra en una esquina una tarjeta de respuestas sin leer que puedes arrastrar',
        'indicator.drag': 'Arrastra para mover',
        'card.close': 'Cerrar',
        'card.more': '{count} más',
        'card.confirmBody': 'No se mostrará durante esta ejecución. Reinicia DSH o vuelve a activar «Respuestas sin leer» para recuperarla.',
        'card.cancel': 'Cancelar',
        'card.confirm': 'Ocultar',
      },
      fr: {
        ready: 'Réponse terminée',
        readyBody: '“{title}” a fini de répondre',
        readyBodyHidden: 'Une réponse est prête',
        failed: 'Échec du tour',
        failedBody: '“{title}” n’a pas abouti',
        failedBodyHidden: 'Le tour n’a pas abouti',
        approval: 'Approbation requise',
        approvalBody: '“{title}” attend votre approbation',
        approvalBodyHidden: 'Un outil attend votre approbation',
        question: 'En attente de votre réponse',
        questionBody: '“{title}” attend votre réponse',
        questionBodyHidden: 'Une conversation attend votre réponse',
        planReview: 'Plan à examiner',
        planReviewBody: '“{title}” a un plan à examiner',
        planReviewBodyHidden: 'Un plan attend votre examen',
        conversation: 'Conversation',
        subagent: 'Sous-agent · {title}',
        unreadOne: '“{title}” a une nouvelle réponse',
        unreadOneHidden: 'Une conversation a une nouvelle réponse',
        unread: '{count} conversations ont de nouvelles réponses',
        'master.title': 'Notifications',
        'master.desc': 'Notifications de bureau et un son lorsqu’une conversation se termine ou a besoin de vous',
        'master.more': 'Plus de réglages de notifications',
        'completion.title': 'À la fin d’une conversation',
        'completion.desc': 'Choisissez quand une réponse terminée vous notifie',
        'completion.never': 'Jamais',
        'completion.unfocused': 'Seulement en arrière-plan',
        'completion.always': 'Toujours',
        'approvals.title': 'Demandes d’approbation',
        'approvals.desc': 'Notifier lorsqu’un outil ou une action nécessite votre approbation',
        'pending.title': 'Questions en attente',
        'pending.desc': 'Examen de plan, questions ou saisie en attente de votre part',
        'sound.title': 'Son de notification',
        'sound.desc': 'Le son joué à chaque notification',
        'sound.off': 'Désactivé',
        'sound.default': 'Par défaut',
        'sound.custom': 'Personnalisé',
        'sound.preview': 'Écouter',
        'sound.format': 'Utilisez un fichier wav, mp3, ogg ou m4a',
        'sound.size': 'Le fichier ne doit pas dépasser 1 Mo',
        'sound.duration': 'Le son ne doit pas dépasser 5 secondes',
        'sound.storeFailed': 'Le fichier n’a pas pu être stocké sur cette machine',
        'hideTitle.title': 'Masquer les titres des conversations',
        'hideTitle.desc': 'Afficher uniquement “nouvelle réponse”, pas le titre de la conversation',
        'indicator.title': 'Réponses non lues',
        'indicator.desc': 'Affiche dans un coin une carte des réponses non lues, déplaçable par glisser',
        'indicator.drag': 'Faire glisser pour déplacer',
        'card.close': 'Fermer',
        'card.more': '{count} de plus',
        'card.confirmBody': 'Elle reste masquée pour cette exécution. Redémarrez DSH ou réactivez « Réponses non lues » pour la faire revenir.',
        'card.cancel': 'Annuler',
        'card.confirm': 'Masquer',
      },
      de: {
        ready: 'Antwort abgeschlossen',
        readyBody: '“{title}” hat die Antwort abgeschlossen',
        readyBodyHidden: 'Eine Antwort ist bereit',
        failed: 'Durchlauf fehlgeschlagen',
        failedBody: '“{title}” wurde nicht abgeschlossen',
        failedBodyHidden: 'Der Durchlauf wurde nicht abgeschlossen',
        approval: 'Genehmigung erforderlich',
        approvalBody: '“{title}” wartet auf Ihre Genehmigung',
        approvalBodyHidden: 'Ein Tool wartet auf Ihre Genehmigung',
        question: 'Wartet auf Sie',
        questionBody: '“{title}” wartet auf Ihre Antwort',
        questionBodyHidden: 'Eine Unterhaltung wartet auf Ihre Antwort',
        planReview: 'Plan zur Prüfung',
        planReviewBody: '“{title}” hat einen Plan zur Prüfung für Sie',
        planReviewBodyHidden: 'Ein Plan wartet auf Ihre Prüfung',
        conversation: 'Unterhaltung',
        subagent: 'Subagent · {title}',
        unreadOne: '“{title}” hat eine neue Antwort',
        unreadOneHidden: 'Eine Unterhaltung hat eine neue Antwort',
        unread: '{count} Unterhaltungen haben neue Antworten',
        'master.title': 'Benachrichtigungen',
        'master.desc': 'Desktop-Benachrichtigungen und ein Ton, wenn eine Unterhaltung endet oder Sie braucht',
        'master.more': 'Weitere Benachrichtigungseinstellungen',
        'completion.title': 'Wenn eine Unterhaltung endet',
        'completion.desc': 'Legen Sie fest, wann eine fertige Antwort Sie benachrichtigt',
        'completion.never': 'Nie',
        'completion.unfocused': 'Nur im Hintergrund',
        'completion.always': 'Immer',
        'approvals.title': 'Genehmigungsanfragen',
        'approvals.desc': 'Benachrichtigen, wenn ein Tool oder eine Aktion Ihre Genehmigung braucht',
        'pending.title': 'Offene Fragen',
        'pending.desc': 'Planprüfung, Fragen oder Eingaben, die auf Sie warten',
        'sound.title': 'Benachrichtigungston',
        'sound.desc': 'Der Ton, der bei jeder Benachrichtigung abgespielt wird',
        'sound.off': 'Aus',
        'sound.default': 'Standard',
        'sound.custom': 'Benutzerdefiniert',
        'sound.preview': 'Anhören',
        'sound.format': 'Verwenden Sie eine Datei im Format wav, mp3, ogg oder m4a',
        'sound.size': 'Die Datei darf höchstens 1 MB groß sein',
        'sound.duration': 'Der Ton darf höchstens 5 Sekunden lang sein',
        'sound.storeFailed': 'Die Datei konnte auf diesem Computer nicht gespeichert werden',
        'hideTitle.title': 'Unterhaltungstitel ausblenden',
        'hideTitle.desc': 'Nur “neue Antwort” anzeigen, nicht den Unterhaltungstitel',
        'indicator.title': 'Ungelesene Antworten',
        'indicator.desc': 'Zeigt in einer Ecke eine verschiebbare Karte mit ungelesenen Antworten',
        'indicator.drag': 'Zum Verschieben ziehen',
        'card.close': 'Schließen',
        'card.more': 'Noch {count}',
        'card.confirmBody': 'Sie bleibt für diesen Lauf ausgeblendet. DSH neu starten oder „Ungelesene Antworten“ erneut einschalten, um sie zurückzuholen.',
        'card.cancel': 'Abbrechen',
        'card.confirm': 'Ausblenden',
      },
      ru: {
        ready: 'Ответ завершён',
        readyBody: '“{title}”: ответ завершён',
        readyBodyHidden: 'Ответ готов',
        failed: 'Ход не выполнен',
        failedBody: '“{title}”: ход не завершён',
        failedBodyHidden: 'Ход не завершён',
        approval: 'Требуется одобрение',
        approvalBody: '“{title}” ожидает вашего одобрения',
        approvalBodyHidden: 'Инструмент ожидает вашего одобрения',
        question: 'Ожидает ответа',
        questionBody: '“{title}” ожидает вашего ответа',
        questionBodyHidden: 'Беседа ожидает вашего ответа',
        planReview: 'План на проверку',
        planReviewBody: '“{title}”: есть план на проверку',
        planReviewBodyHidden: 'План ожидает вашей проверки',
        conversation: 'Беседа',
        subagent: 'Субагент · {title}',
        unreadOne: '“{title}”: новый ответ',
        unreadOneHidden: 'В беседе есть новый ответ',
        unread: 'Новые ответы в беседах: {count}',
        'master.title': 'Уведомления',
        'master.desc': 'Уведомления на рабочем столе и звук, когда беседа завершается или требует вашего внимания',
        'master.more': 'Другие настройки уведомлений',
        'completion.title': 'При завершении беседы',
        'completion.desc': 'Выберите, когда уведомлять о завершённом ответе',
        'completion.never': 'Никогда',
        'completion.unfocused': 'Только когда окно не активно',
        'completion.always': 'Всегда',
        'approvals.title': 'Запросы одобрения',
        'approvals.desc': 'Уведомлять, когда инструменту или действию требуется ваше одобрение',
        'pending.title': 'Ожидающие вопросы',
        'pending.desc': 'Проверка плана, вопросы или ввод, которые ждут вас',
        'sound.title': 'Звук уведомления',
        'sound.desc': 'Звук, который воспроизводится при каждом уведомлении',
        'sound.off': 'Выкл.',
        'sound.default': 'По умолчанию',
        'sound.custom': 'Свой',
        'sound.preview': 'Прослушать',
        'sound.format': 'Используйте файл wav, mp3, ogg или m4a',
        'sound.size': 'Размер файла не должен превышать 1 МБ',
        'sound.duration': 'Звук должен длиться не более 5 секунд',
        'sound.storeFailed': 'Не удалось сохранить файл на этом компьютере',
        'hideTitle.title': 'Скрывать названия бесед',
        'hideTitle.desc': 'Показывать только “новый ответ”, без названия беседы',
        'indicator.title': 'Непрочитанные ответы',
        'indicator.desc': 'Показывает в углу перетаскиваемую карточку с непрочитанными ответами',
        'indicator.drag': 'Перетащите, чтобы переместить',
        'card.close': 'Закрыть',
        'card.more': 'Ещё {count}',
        'card.confirmBody': 'Скрыта до конца этого запуска. Перезапустите DSH или заново включите «Непрочитанные ответы».',
        'card.cancel': 'Отмена',
        'card.confirm': 'Скрыть',
      },
      pt: {
        ready: 'Resposta concluída',
        readyBody: '“{title}” terminou de responder',
        readyBodyHidden: 'Há uma resposta pronta',
        failed: 'Turno falhou',
        failedBody: '“{title}” não terminou',
        failedBodyHidden: 'O turno não terminou',
        approval: 'Aprovação necessária',
        approvalBody: '“{title}” está aguardando sua aprovação',
        approvalBodyHidden: 'Uma ferramenta está aguardando sua aprovação',
        question: 'Aguardando você',
        questionBody: '“{title}” está aguardando sua resposta',
        questionBodyHidden: 'Uma conversa está aguardando sua resposta',
        planReview: 'Plano aguardando revisão',
        planReviewBody: '“{title}” tem um plano para você revisar',
        planReviewBodyHidden: 'Um plano está aguardando sua revisão',
        conversation: 'Conversa',
        subagent: 'Subagente · {title}',
        unreadOne: '“{title}” tem uma nova resposta',
        unreadOneHidden: 'Uma conversa tem uma nova resposta',
        unread: '{count} conversas têm novas respostas',
        'master.title': 'Notificações',
        'master.desc': 'Notificações da área de trabalho e um som quando uma conversa termina ou precisa de você',
        'master.more': 'Mais configurações de notificação',
        'completion.title': 'Quando uma conversa termina',
        'completion.desc': 'Escolha quando uma resposta concluída notifica você',
        'completion.never': 'Nunca',
        'completion.unfocused': 'Somente quando sem foco',
        'completion.always': 'Sempre',
        'approvals.title': 'Solicitações de aprovação',
        'approvals.desc': 'Notificar quando uma ferramenta ou ação precisa da sua aprovação',
        'pending.title': 'Perguntas pendentes',
        'pending.desc': 'Revisão de plano, perguntas ou entradas aguardando você',
        'sound.title': 'Som de notificação',
        'sound.desc': 'O som reproduzido em cada notificação',
        'sound.off': 'Desativado',
        'sound.default': 'Padrão',
        'sound.custom': 'Personalizado',
        'sound.preview': 'Ouvir',
        'sound.format': 'Use um arquivo wav, mp3, ogg ou m4a',
        'sound.size': 'O arquivo deve ter 1 MB ou menos',
        'sound.duration': 'O som deve ter 5 segundos ou menos',
        'sound.storeFailed': 'Não foi possível armazenar o arquivo neste computador',
        'hideTitle.title': 'Ocultar títulos das conversas',
        'hideTitle.desc': 'Mostrar apenas “nova resposta”, não o título da conversa',
        'indicator.title': 'Respostas não lidas',
        'indicator.desc': 'Mostra em um canto um cartão de respostas não lidas que pode ser arrastado',
        'indicator.drag': 'Arraste para mover',
        'card.close': 'Fechar',
        'card.more': 'Mais {count}',
        'card.confirmBody': 'Fica oculta nesta execução. Reinicie o DSH ou reative «Respostas não lidas» para trazê-la de volta.',
        'card.cancel': 'Cancelar',
        'card.confirm': 'Ocultar',
      },
    }

    // ---- storage -------------------------------------------------------

    /** Read one JSON value, treating blocked or malformed storage as absent. */
    function readJson(key) {
      try {
        const raw = globalThis.localStorage?.getItem(key)
        if (raw === null || raw === undefined || raw === '') return undefined
        const parsed = JSON.parse(raw)
        return parsed !== null && typeof parsed === 'object' ? parsed : undefined
      } catch {
        return undefined
      }
    }

    /** Persist one JSON value.
     * @returns whether the value was stored.
     */
    function writeJson(key, value) {
      try {
        globalThis.localStorage?.setItem(key, JSON.stringify(value))
        return true
      } catch {
        return false
      }
    }

    /** Drop one stored key; an unavailable storage is already "dropped". */
    function removeKey(key) {
      try {
        globalThis.localStorage?.removeItem(key)
      } catch {
        // Nothing to clean up when the storage itself is blocked.
      }
    }

    /** Narrow a stored or projected object to the fields this bundle reads. */
    function resolvePrefs(value) {
      const source = value !== null && typeof value === 'object' ? value : {}
      const completion = source.completion === 'never' || source.completion === 'always'
        ? source.completion
        : DEFAULT_PREFS.completion
      const sound = source.sound === 'off' || source.sound === 'custom' ? source.sound : DEFAULT_PREFS.sound
      return {
        master: source.master !== false,
        completion,
        approvals: source.approvals !== false,
        pending: source.pending !== false,
        sound,
        hideTitle: source.hideTitle === true,
        unread: source.unread !== false,
        unreadPosition: typeof source.unreadPosition === 'string' ? source.unreadPosition : '',
      }
    }

    /**
     * One preference source for every caller: the Host settings form when the
     * transport is present, this browser's storage otherwise. `snapshot` keeps a
     * stable identity until a value changes, so a slot hook can select from it.
     */
    function createPreferences() {
      let stored = readJson(PREFS_KEY) ?? {}
      let form
      let unsubscribe
      let current = resolvePrefs(stored)
      let snapshot = { status: 'ready', value: current }
      const listeners = new Set()

      const publish = () => {
        current = resolvePrefs(form === undefined ? stored : form.getSnapshot()?.value)
        snapshot = { status: 'ready', value: current }
        for (const listener of [...listeners]) {
          try {
            listener()
          } catch {
            // One failed subscriber must not stop the others.
          }
        }
      }

      return {
        /** Registration hook source (`hooks: { prefs }` → `usePrefs`). */
        source: {
          getSnapshot: () => snapshot,
          subscribe: (listener) => {
            listeners.add(listener)
            return () => { listeners.delete(listener) }
          },
        },
        /** Resolved values for the event path. */
        get: () => current,
        /** Whether these values come from the Host document. */
        hostBacked: () => form !== undefined,
        /** Queue one field write and publish the accepted value. */
        async set(field, value) {
          if (form !== undefined) {
            try {
              await form.set(field, value)
            } catch {
              // A refused or unreachable write leaves the accepted value in place.
            }
            publish()
            return true
          }
          stored = { ...stored, [field]: value }
          writeJson(PREFS_KEY, stored)
          publish()
          return true
        },
        /** Follow a Host settings form. */
        attach(next) {
          unsubscribe?.()
          form = next
          unsubscribe = next.subscribe(publish)
          publish()
        },
        /** Fall back to this browser's storage (the form went away). */
        detach() {
          unsubscribe?.()
          unsubscribe = undefined
          form = undefined
          publish()
        },
        dispose() {
          unsubscribe?.()
          unsubscribe = undefined
          listeners.clear()
        },
      }
    }

    // ---- audio ---------------------------------------------------------

    /** File extension of a chosen sound, lower-cased. */
    function extensionOf(name) {
      if (typeof name !== 'string') return ''
      const index = name.lastIndexOf('.')
      return index === -1 ? '' : name.slice(index + 1).toLowerCase()
    }

    /** Read a chosen file as a Data URL. */
    function readDataUrl(file) {
      return new Promise((resolve, reject) => {
        const Reader = globalThis.FileReader
        if (typeof Reader === 'function') {
          const reader = new Reader()
          reader.onload = () => resolve(String(reader.result))
          reader.onerror = () => reject(new Error('the file could not be read'))
          reader.readAsDataURL(file)
          return
        }
        if (typeof file.arrayBuffer === 'function') {
          void file.arrayBuffer().then((buffer) => {
            let binary = ''
            for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte)
            const base64 = globalThis.btoa?.(binary)
            if (typeof base64 !== 'string') {
              reject(new Error('no base64 encoder'))
              return
            }
            resolve(`data:audio/${extensionOf(file.name)};base64,${base64}`)
          }).catch(reject)
          return
        }
        reject(new Error('no file reader'))
      })
    }

    /** Measure a Data URL's playback length in seconds, or undefined. */
    function measureDuration(dataUrl) {
      return new Promise((resolve) => {
        const Ctor = globalThis.Audio
        if (typeof Ctor !== 'function') {
          resolve(undefined)
          return
        }
        let settled = false
        const finish = (value) => {
          if (settled) return
          settled = true
          resolve(value)
        }
        try {
          const player = new Ctor(dataUrl)
          player.addEventListener?.('loadedmetadata', () => {
            const seconds = Number(player.duration)
            finish(Number.isFinite(seconds) && seconds > 0 ? seconds : undefined)
          })
          player.addEventListener?.('error', () => finish(undefined))
          // A shell that never reports metadata must not hang the row forever.
          setTimeout(() => finish(undefined), 4000)
        } catch {
          finish(undefined)
        }
      })
    }

    /**
     * Validate a chosen sound and keep it on this machine.
     * @returns `{ ok: true }` or `{ ok: false, reason }` where the reason names a message key.
     */
    async function acceptAudio(file) {
      if (file === undefined || file === null) return { ok: false, reason: 'format' }
      if (!AUDIO_EXTENSIONS.includes(extensionOf(file.name))) return { ok: false, reason: 'format' }
      const bytes = typeof file.size === 'number' ? file.size : 0
      if (bytes <= 0) return { ok: false, reason: 'format' }
      if (bytes > AUDIO_LIMIT_BYTES) return { ok: false, reason: 'size' }
      let dataUrl
      try {
        dataUrl = await readDataUrl(file)
      } catch {
        return { ok: false, reason: 'format' }
      }
      const seconds = await measureDuration(dataUrl)
      if (seconds === undefined) return { ok: false, reason: 'format' }
      if (seconds > AUDIO_LIMIT_SECONDS + 0.05) return { ok: false, reason: 'duration' }
      const stored = {
        name: typeof file.name === 'string' ? file.name : '',
        dataUrl,
        bytes,
        durationMs: Math.round(seconds * 1000),
      }
      if (!writeJson(AUDIO_KEY, stored)) return { ok: false, reason: 'storeFailed' }
      return { ok: true }
    }

    /** The chosen custom sound, when one is stored. */
    function storedAudio() {
      const value = readJson(AUDIO_KEY)
      return typeof value?.dataUrl === 'string' ? value : undefined
    }

    /**
     * Whether the unread card was closed by hand. The dismissal lasts for this
     * page and run only: re-enabling the indicator, or restarting DSH, brings
     * the card back.
     */
    function createDismissal() {
      let snapshot = { dismissed: false }
      const listeners = new Set()
      const publish = () => {
        for (const listener of [...listeners]) {
          try {
            listener()
          } catch {
            // One failed subscriber must not stop the others.
          }
        }
      }
      return {
        source: {
          getSnapshot: () => snapshot,
          subscribe: (listener) => {
            listeners.add(listener)
            return () => { listeners.delete(listener) }
          },
        },
        dismiss() {
          if (snapshot.dismissed) return
          snapshot = { dismissed: true }
          publish()
        },
        reset() {
          if (!snapshot.dismissed) return
          snapshot = { dismissed: false }
          publish()
        },
      }
    }


    /**
     * Whether the master row's sub-rows are expanded. It lives beside the
     * preferences so the master row and the six rows it governs share it: the
     * rows are separate slot entries and cannot hold component state together.
     */
    function createDisclosure() {
      let snapshot = { open: false }
      const listeners = new Set()
      return {
        source: {
          getSnapshot: () => snapshot,
          subscribe: (listener) => {
            listeners.add(listener)
            return () => { listeners.delete(listener) }
          },
        },
        toggle() {
          snapshot = { open: snapshot.open !== true }
          for (const listener of [...listeners]) {
            try {
              listener()
            } catch {
              // One failed subscriber must not stop the others.
            }
          }
        },
      }
    }

    const rowStyle = {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '24px',
      padding: '18px 0',
      borderBottom: '1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.16))',
    }

    /** A sub-row indents, so the six rows read as one group with its children. */
    function childRowStyle(child) {
      return child === true ? { ...rowStyle, paddingLeft: '20px' } : rowStyle
    }

    const dashStyle = {
      flex: '0 0 auto',
      width: '18px',
      color: 'var(--dsw-alias-label-secondary, GrayText)',
      lineHeight: '20px',
    }

    const rowTextStyle = {
      display: 'flex',
      flexDirection: 'column',
      gap: '4px',
      minWidth: '0',
    }

    const rowTitleStyle = {
      color: 'var(--dsw-alias-label-primary, CanvasText)',
      fontSize: '14px',
      lineHeight: '20px',
    }

    const rowDescStyle = {
      color: 'var(--dsw-alias-label-secondary, GrayText)',
      fontSize: '12px',
      lineHeight: '18px',
    }

    const controlStyle = {
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      flex: '0 0 auto',
    }

    function switchStyle(on) {
      return {
        position: 'relative',
        flex: '0 0 auto',
        width: '36px',
        height: '20px',
        padding: '0',
        border: 'none',
        borderRadius: '999px',
        cursor: 'pointer',
        // The shipped General rows fill the track with the primary label color
        // in the on state and a neutral gray when off; the knob is the base
        // surface, so both themes invert together.
        background: on
          ? 'var(--dsw-alias-label-primary, #101115)'
          : 'rgba(127, 127, 127, 0.32)',
        transition: 'background 160ms ease',
      }
    }

    function knobStyle(on) {
      return {
        position: 'absolute',
        top: '2px',
        left: on ? '18px' : '2px',
        width: '16px',
        height: '16px',
        borderRadius: '50%',
        background: 'var(--dsw-alias-bg-base, #fff)',
        boxShadow: '0 1px 2px rgba(0, 0, 0, 0.28)',
        transition: 'left 160ms ease',
      }
    }

    const chevronButtonStyle = {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: '24px',
      height: '24px',
      padding: '0',
      flex: '0 0 auto',
      border: 'none',
      borderRadius: '8px',
      background: 'var(--dsw-alias-bg-layer-2, rgba(127, 127, 127, 0.12))',
      color: 'var(--dsw-alias-label-secondary, GrayText)',
      cursor: 'pointer',
    }

    /** The thin stroke chevron the General rows use for their own menus. */
    function Chevron({ open, color }) {
      return h('svg', {
        width: 12,
        height: 12,
        viewBox: '0 0 12 12',
        fill: 'none',
        'aria-hidden': true,
        style: {
          flex: '0 0 auto',
          color: color ?? 'currentColor',
          transition: 'transform 160ms ease',
          transform: open === true ? 'rotate(180deg)' : 'none',
        },
      }, h('path', {
        d: 'M3 4.5 L6 7.5 L9 4.5',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }))
    }

    const selectButtonStyle = {
      display: 'inline-flex',
      alignItems: 'center',
      gap: '6px',
      minWidth: '132px',
      maxWidth: '220px',
      height: '32px',
      padding: '0 10px',
      borderRadius: '8px',
      border: '1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.28))',
      background: 'var(--dsw-alias-bg-layer-2, Canvas)',
      color: 'var(--dsw-alias-label-primary, CanvasText)',
      font: 'inherit',
      fontSize: '13px',
      cursor: 'pointer',
      justifyContent: 'space-between',
    }

    const menuStyle = (anchor) => ({
      position: 'fixed',
      left: `${anchor.left}px`,
      top: `${anchor.top}px`,
      minWidth: `${anchor.width}px`,
      display: 'flex',
      flexDirection: 'column',
      padding: '4px',
      borderRadius: '8px',
      border: '1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.28))',
      background: 'var(--dsw-alias-bg-layer-1, Canvas)',
      boxShadow: '0 10px 28px rgba(0, 0, 0, 0.18)',
      zIndex: 60,
    })

    function optionStyle(selected) {
      return {
        display: 'flex',
        alignItems: 'center',
        minHeight: '30px',
        padding: '0 10px',
        border: 'none',
        borderRadius: '6px',
        background: selected ? 'var(--dsw-alias-bg-layer-2, rgba(127, 127, 127, 0.16))' : 'transparent',
        color: selected
          ? 'var(--dsw-alias-state-business-primary, CanvasText)'
          : 'var(--dsw-alias-label-primary, CanvasText)',
        font: 'inherit',
        fontSize: '13px',
        textAlign: 'left',
        cursor: 'pointer',
      }
    }

    const smallButtonStyle = {
      height: '32px',
      padding: '0 12px',
      borderRadius: '8px',
      border: '1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.28))',
      background: 'var(--dsw-alias-bg-layer-2, Canvas)',
      color: 'var(--dsw-alias-label-primary, CanvasText)',
      font: 'inherit',
      fontSize: '13px',
      cursor: 'pointer',
    }

    const errorStyle = {
      color: 'var(--dsw-alias-state-error-primary, #d93025)',
      fontSize: '12px',
      lineHeight: '18px',
      maxWidth: '240px',
      textAlign: 'right',
    }

    /**
     * One settings row: copy on the left, control on the right.
     * @param props.child - marks a row that belongs under the master switch.
     */
    function Row({ title, desc, children, child }) {
      const copy = h('div', { style: rowTextStyle },
        h('div', { style: rowTitleStyle }, title),
        desc === undefined ? null : h('div', { style: rowDescStyle }, desc))
      return h('div', { style: childRowStyle(child) },
        // The marker sits in its own gutter so the description lines up with
        // the title instead of the dash.
        child === true
          ? h('div', { style: { display: 'flex', alignItems: 'flex-start', minWidth: '0' } },
            h('span', { 'aria-hidden': true, style: dashStyle }, '—'),
            copy)
          : copy,
        h('div', { style: controlStyle }, children))
    }

    /** An accessible on/off switch drawn to match the shipped settings rows. */
    function Switch({ checked, label, onToggle }) {
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': checked === true,
        'aria-label': label,
        onClick: onToggle,
        style: switchStyle(checked === true),
      }, h('span', { 'aria-hidden': true, style: knobStyle(checked === true) }))
    }

    /** A self-drawn dropdown; the menu is placed from the button's box so it cannot clip. */
    function Select({ label, value, options, onChange }) {
      const [open, setOpen] = React.useState(false)
      const [anchor, setAnchor] = React.useState({ left: 0, top: 0, width: 132 })
      const button = React.useRef(null)
      const wrapper = React.useRef(null)
      const chosen = options.find(option => option.id === value) ?? options[0]

      React.useEffect(() => {
        if (!open) return undefined
        const doc = globalThis.document
        if (doc === undefined) return undefined
        const onPointer = (event) => {
          if (wrapper.current !== null && wrapper.current.contains?.(event.target)) return
          setOpen(false)
        }
        const onKey = (event) => {
          if (event.key === 'Escape') setOpen(false)
        }
        doc.addEventListener('pointerdown', onPointer, true)
        doc.addEventListener('keydown', onKey)
        return () => {
          doc.removeEventListener('pointerdown', onPointer, true)
          doc.removeEventListener('keydown', onKey)
        }
      }, [open])

      const toggle = () => {
        const node = button.current
        if (node !== null && typeof node.getBoundingClientRect === 'function') {
          const rect = node.getBoundingClientRect()
          setAnchor({ left: rect.left, top: rect.bottom + 4, width: rect.width })
        }
        setOpen(open === true ? false : true)
      }

      return h('div', { ref: wrapper, style: { position: 'relative', flex: '0 0 auto' } },
        h('button', {
          type: 'button',
          ref: button,
          'aria-haspopup': 'listbox',
          'aria-expanded': open === true,
          'aria-label': label,
          onClick: toggle,
          style: selectButtonStyle,
        },
        h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, chosen?.label),
        h(Chevron, { open, color: 'var(--dsw-alias-label-secondary, GrayText)' })),
        open === true
          ? h('div', { role: 'listbox', 'aria-label': label, style: menuStyle(anchor) },
            options.map(option => h('button', {
              key: option.id,
              type: 'button',
              role: 'option',
              'aria-selected': option.id === value,
              onClick: () => {
                setOpen(false)
                onChange(option.id)
              },
              style: optionStyle(option.id === value),
            }, option.label)))
          : null)
    }

    // ---- the six preference rows ---------------------------------------

    /** Master switch plus the disclosure that reveals its five sub-rows. */
    function MasterRow({ usePrefs, setPref, useDisclosure, toggleDisclosure, t }) {
      const value = usePrefs(snapshot => snapshot.value)
      const open = useDisclosure(snapshot => snapshot.open)
      const more = t('master.more')
      return h(Row, { title: t('master.title'), desc: t('master.desc') },
        h(Switch, {
          checked: value.master,
          label: t('master.title'),
          onToggle: () => { setPref('master', value.master !== true) },
        }),
        h('button', {
          type: 'button',
          'aria-expanded': open === true,
          'aria-label': more,
          title: more,
          // With the master switch off there is nothing to reveal, so the
          // disclosure is shown but muted instead of opening onto emptiness.
          disabled: value.master !== true,
          onClick: toggleDisclosure,
          style: value.master === true
            ? chevronButtonStyle
            : { ...chevronButtonStyle, opacity: 0.45, cursor: 'default' },
        }, h(Chevron, { open })))
    }

    /** Turn-completion announcements: never, only when unfocused, or always. */
    function CompletionRow({ usePrefs, useDisclosure, setPref, t }) {
      const value = usePrefs(snapshot => snapshot.value)
      const open = useDisclosure(snapshot => snapshot.open)
      if (value.master !== true || open !== true) return null
      return h(Row, { title: t('completion.title'), desc: t('completion.desc'), child: true },
        h(Select, {
          label: t('completion.title'),
          value: value.completion,
          options: [
            { id: 'never', label: t('completion.never') },
            { id: 'unfocused', label: t('completion.unfocused') },
            { id: 'always', label: t('completion.always') },
          ],
          onChange: (next) => { setPref('completion', next) },
        }))
    }

    /** Approval-request announcements. */
    function ApprovalsRow({ usePrefs, useDisclosure, setPref, t }) {
      const value = usePrefs(snapshot => snapshot.value)
      const open = useDisclosure(snapshot => snapshot.open)
      if (value.master !== true || open !== true) return null
      return h(Row, { title: t('approvals.title'), desc: t('approvals.desc'), child: true },
        h(Switch, {
          checked: value.approvals,
          label: t('approvals.title'),
          onToggle: () => { setPref('approvals', value.approvals !== true) },
        }))
    }

    /** Plan-review, question, and input requests. */
    function PendingRow({ usePrefs, useDisclosure, setPref, t }) {
      const value = usePrefs(snapshot => snapshot.value)
      const open = useDisclosure(snapshot => snapshot.open)
      if (value.master !== true || open !== true) return null
      return h(Row, { title: t('pending.title'), desc: t('pending.desc'), child: true },
        h(Switch, {
          checked: value.pending,
          label: t('pending.title'),
          onToggle: () => { setPref('pending', value.pending !== true) },
        }))
    }

    /** Chime choice; picking a custom sound is the one gesture that opens the picker. */
    function SoundRow({ usePrefs, useDisclosure, setPref, t, acceptAudio, previewSound }) {
      const value = usePrefs(snapshot => snapshot.value)
      const open = useDisclosure(snapshot => snapshot.open)
      const [error, setError] = React.useState('')
      const input = React.useRef(null)
      if (value.master !== true || open !== true) return null
      const choose = (file) => {
        if (file === undefined || file === null) return
        void acceptAudio(file).then((result) => {
          setError(result.ok === true ? '' : t(`sound.${result.reason}`))
        })
      }
      return h(Row, { title: t('sound.title'), desc: t('sound.desc'), child: true },
        h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px' } },
          h('div', { style: controlStyle },
            h('button', {
              type: 'button',
              style: smallButtonStyle,
              onClick: previewSound,
              disabled: value.sound === 'off',
            }, t('sound.preview')),
            h(Select, {
              label: t('sound.title'),
              value: value.sound,
              options: [
                { id: 'off', label: t('sound.off') },
                { id: 'default', label: t('sound.default') },
                { id: 'custom', label: t('sound.custom') },
              ],
              onChange: (next) => {
                setPref('sound', next)
                // No separate button: the choice itself opens the dialog, and
                // choosing it again replaces the stored file.
                if (next === 'custom') input.current?.click?.()
              },
            })),
          // Mounted in every mode so the dropdown can open it in the same gesture.
          h('input', {
            ref: input,
            type: 'file',
            accept: '.wav,.mp3,.ogg,.m4a,audio/*',
            style: { display: 'none' },
            onChange: (event) => {
              choose(event?.target?.files?.[0])
              if (event?.target !== undefined) event.target.value = ''
            },
          }),
          error === '' ? null : h('div', { style: errorStyle }, error)))
    }

    /** Privacy switch: notifications carry no conversation title. */
    function HideTitleRow({ usePrefs, useDisclosure, setPref, t }) {
      const value = usePrefs(snapshot => snapshot.value)
      const open = useDisclosure(snapshot => snapshot.open)
      if (value.master !== true || open !== true) return null
      return h(Row, { title: t('hideTitle.title'), desc: t('hideTitle.desc'), child: true },
        h(Switch, {
          checked: value.hideTitle,
          label: t('hideTitle.title'),
          onToggle: () => { setPref('hideTitle', value.hideTitle !== true) },
        }))
    }

    /** Whether the unread card is offered at all. */
    function UnreadRow({ usePrefs, useDisclosure, setPref, t }) {
      const value = usePrefs(snapshot => snapshot.value)
      const open = useDisclosure(snapshot => snapshot.open)
      if (value.master !== true || open !== true) return null
      return h(Row, { title: t('indicator.title'), desc: t('indicator.desc'), child: true },
        h(Switch, {
          checked: value.unread,
          label: t('indicator.title'),
          onToggle: () => { setPref('unread', value.unread !== true) },
        }))
    }

    // ---- unread card ---------------------------------------------------

    /** Card width in CSS pixels; the stored position is measured from the edges. */
    const CARD_WIDTH = 300
    /** Clear of the composer's send button, which the old pill sat on. */
    const DEFAULT_POSITION = { right: 20, bottom: 140 }
    /** The card never hugs an edge closer than this, so it stays draggable. */
    const CARD_MARGIN = 8

    /** Parse the stored `right:<px>,bottom:<px>` form. */
    function parsePosition(text) {
      if (typeof text !== 'string' || text === '') return { ...DEFAULT_POSITION }
      const right = /right:\s*(-?\d+(?:\.\d+)?)/.exec(text)
      const bottom = /bottom:\s*(-?\d+(?:\.\d+)?)/.exec(text)
      if (right === null || bottom === null) return { ...DEFAULT_POSITION }
      return { right: Number(right[1]), bottom: Number(bottom[1]) }
    }

    /** Serialize a position for the Host setting. */
    function formatPosition(position) {
      return `right:${Math.round(position.right)},bottom:${Math.round(position.bottom)}`
    }

    /** Keep the whole card inside the viewport, whatever the window or drag says. */
    function clampPosition(position, size) {
      const width = typeof size?.width === 'number' && size.width > 0 ? size.width : CARD_WIDTH
      const height = typeof size?.height === 'number' && size.height > 0 ? size.height : 120
      const viewWidth = Number(globalThis.window?.innerWidth) || 0
      const viewHeight = Number(globalThis.window?.innerHeight) || 0
      const maxRight = Math.max(CARD_MARGIN, viewWidth - width - CARD_MARGIN)
      const maxBottom = Math.max(CARD_MARGIN, viewHeight - height - CARD_MARGIN)
      return {
        right: Math.min(Math.max(CARD_MARGIN, position.right), maxRight),
        bottom: Math.min(Math.max(CARD_MARGIN, position.bottom), maxBottom),
      }
    }

    const cardStyle = (position) => ({
      position: 'fixed',
      right: `${position.right}px`,
      bottom: `${position.bottom}px`,
      width: `${CARD_WIDTH}px`,
      maxWidth: 'calc(100vw - 32px)',
      display: 'flex',
      flexDirection: 'column',
      // The header and the list own their padding, so the divider can run
      // edge to edge and the rounded corners stay clean.
      gap: '0',
      padding: '0',
      overflow: 'hidden',
      borderRadius: '12px',
      border: '1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22))',
      background: 'var(--dsw-alias-bg-layer-1, Canvas)',
      color: 'var(--dsw-alias-label-primary, CanvasText)',
      boxShadow: '0 12px 32px rgba(0, 0, 0, 0.18)',
      pointerEvents: 'auto',
      zIndex: 30,
    })

    /** Header band: a tinted strip and a divider separate the summary from the list. */
    const cardHeaderStyle = (hasList) => ({
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      padding: hasList ? '12px 12px 10px' : '12px',
      background: hasList
        ? 'var(--dsw-alias-bg-layer-2, rgba(127, 127, 127, 0.06))'
        : 'transparent',
      borderBottom: hasList
        ? '1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.18))'
        : undefined,
    })

    const cardDragStyle = {
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      flex: '1 1 auto',
      minWidth: '0',
      cursor: 'grab',
      userSelect: 'none',
      touchAction: 'none',
    }

    const cardTitleStyle = {
      flex: '1 1 auto',
      minWidth: '0',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
      fontSize: '13px',
      lineHeight: '18px',
      fontWeight: '600',
    }

    const closeButtonStyle = {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: '22px',
      height: '22px',
      padding: '0',
      flex: '0 0 auto',
      border: 'none',
      borderRadius: '6px',
      background: 'transparent',
      color: 'var(--dsw-alias-label-secondary, GrayText)',
      fontSize: '15px',
      lineHeight: '1',
      cursor: 'pointer',
    }

    const dotStyle = {
      width: '7px',
      height: '7px',
      borderRadius: '50%',
      flex: '0 0 auto',
      background: 'var(--dsw-alias-state-business-primary, #4d6bfe)',
    }

    const cardListStyle = {
      display: 'flex',
      flexDirection: 'column',
      gap: '2px',
      padding: '6px',
      maxHeight: '176px',
      overflowY: 'auto',
    }

    const cardItemStyle = {
      display: 'block',
      width: '100%',
      padding: '7px 8px',
      border: 'none',
      borderRadius: '8px',
      background: 'transparent',
      color: 'var(--dsw-alias-label-primary, CanvasText)',
      font: 'inherit',
      fontSize: '13px',
      lineHeight: '18px',
      textAlign: 'left',
      cursor: 'pointer',
    }

    const cardMoreStyle = {
      padding: '2px 12px 10px',
      color: 'var(--dsw-alias-label-secondary, GrayText)',
      fontSize: '12px',
      lineHeight: '18px',
    }

    /** Footer that turns the close button into a decision. */
    const cardConfirmStyle = {
      display: 'flex',
      flexDirection: 'column',
      gap: '8px',
      padding: '8px 12px 10px',
      borderTop: '1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.18))',
    }

    const cardConfirmTextStyle = {
      color: 'var(--dsw-alias-label-secondary, GrayText)',
      fontSize: '12px',
      lineHeight: '17px',
    }

    const cardConfirmActionsStyle = {
      display: 'flex',
      justifyContent: 'flex-end',
      gap: '8px',
    }

    const cardActionStyle = {
      height: '26px',
      padding: '0 10px',
      border: 'none',
      borderRadius: '7px',
      font: 'inherit',
      fontSize: '12px',
      cursor: 'pointer',
    }

    const cardCancelStyle = {
      ...cardActionStyle,
      background: 'transparent',
      color: 'var(--dsw-alias-label-secondary, GrayText)',
    }

    const cardConfirmButtonStyle = {
      ...cardActionStyle,
      background: 'var(--dsw-alias-label-primary, #101115)',
      color: 'var(--dsw-alias-bg-base, #fff)',
    }

    /** Unread Sessions ordered by activity; draft Sessions are never listed. */
    function collectUnread(statuses, state) {
      if (statuses === undefined || state === undefined) return []
      const unread = []
      for (const [sessionId, status] of statuses) {
        if (status?.completionUnread !== true) continue
        const row = state.byId?.[sessionId]
        if (row?.blank === true) continue
        const title = typeof row?.displayTitle === 'string' ? row.displayTitle : ''
        unread.push({ id: sessionId, title, updatedAt: row?.updatedAt ?? 0 })
      }
      unread.sort((left, right) => right.updatedAt - left.updatedAt)
      return unread
    }

    /** One conversation inside the card; hover keeps it looking clickable. */
    function CardRow({ item, onOpen }) {
      const [hover, setHover] = React.useState(false)
      return h('button', {
        type: 'button',
        title: item.title,
        onClick: () => { onOpen(item.id) },
        onMouseEnter: () => { setHover(true) },
        onMouseLeave: () => { setHover(false) },
        style: {
          ...cardItemStyle,
          background: hover ? 'var(--dsw-alias-bg-layer-2, rgba(127, 127, 127, 0.12))' : 'transparent',
        },
      }, h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, item.title))
    }

    /**
     * Draggable unread card in `shell.overlay`: one summary line, up to three
     * conversations, and a close button that asks before hiding the card for
     * the rest of the run.
     */
    function UnreadCard({ useSessions, useSessionStatus, usePrefs, useCard, openSession, dismiss, setPref, t }) {
      const value = usePrefs(snapshot => snapshot.value)
      const card = useCard(snapshot => snapshot.dismissed)
      const statuses = useSessionStatus(snapshot => snapshot)
      const state = useSessions(snapshot => snapshot)
      const node = React.useRef(null)
      const [confirming, setConfirming] = React.useState(false)
      const unread = collectUnread(statuses, state)
      const visible = value.master === true && value.unread === true && card !== true && unread.length > 0
      // A card that disappears must not come back already asking to close.
      React.useEffect(() => {
        if (!visible) setConfirming(false)
      }, [visible])
      if (!visible) return null
      const position = clampPosition(parsePosition(value.unreadPosition))
      const latest = unread[0]
      const label = unread.length > 1
        ? t('unread', { count: unread.length })
        : value.hideTitle === true || latest.title === ''
          ? t('unreadOneHidden')
          : t('unreadOne', { title: latest.title })
      const hidden = value.hideTitle === true

      /** Drag the card by its title; the drop persists the stored position. */
      const startDrag = (event) => {
        const element = node.current
        if (element === null || event?.button !== 0) return
        let frame
        try {
          frame = element.getBoundingClientRect()
        } catch {
          return
        }
        const viewWidth = Number(globalThis.window?.innerWidth) || 0
        const viewHeight = Number(globalThis.window?.innerHeight) || 0
        const origin = {
          x: event.clientX,
          y: event.clientY,
          right: viewWidth - frame.right,
          bottom: viewHeight - frame.bottom,
          width: frame.width,
          height: frame.height,
        }
        let moved = false
        let settled = { right: origin.right, bottom: origin.bottom }
        const move = (moveEvent) => {
          moved = true
          settled = clampPosition({
            right: origin.right - (moveEvent.clientX - origin.x),
            bottom: origin.bottom - (moveEvent.clientY - origin.y),
          }, origin)
          element.style.right = `${settled.right}px`
          element.style.bottom = `${settled.bottom}px`
        }
        const stop = () => {
          const doc = globalThis.document
          doc?.removeEventListener?.('pointermove', move)
          doc?.removeEventListener?.('pointerup', stop)
          doc?.removeEventListener?.('pointercancel', stop)
          if (moved) setPref('unreadPosition', formatPosition(settled))
        }
        const doc = globalThis.document
        doc?.addEventListener?.('pointermove', move)
        doc?.addEventListener?.('pointerup', stop)
        doc?.addEventListener?.('pointercancel', stop)
      }

      return h('div', {
        role: 'region',
        'aria-label': t('indicator.title'),
        ref: node,
        style: cardStyle(position),
      },
      h('div', { style: cardHeaderStyle(hidden === false) },
        h('div', {
          style: cardDragStyle,
          title: t('indicator.drag'),
          onPointerDown: startDrag,
        },
        h('span', { 'aria-hidden': true, style: dotStyle }),
        h('span', { style: cardTitleStyle }, label)),
        h('button', {
          type: 'button',
          'aria-label': t('card.close'),
          title: t('card.close'),
          // The first press only asks; the footer confirms or cancels.
          onClick: () => { setConfirming(confirming !== true) },
          style: closeButtonStyle,
        }, h('span', { 'aria-hidden': true }, '×'))),
      hidden
        ? null
        : h('div', { style: cardListStyle },
          unread.slice(0, 3).map(item => h(CardRow, { key: item.id, item, onOpen: openSession }))),
      hidden === false && unread.length > 3
        ? h('div', { style: cardMoreStyle }, t('card.more', { count: unread.length - 3 }))
        : null,
      confirming === true
        ? h('div', { style: cardConfirmStyle },
          h('div', { style: cardConfirmTextStyle }, t('card.confirmBody')),
          h('div', { style: cardConfirmActionsStyle },
            h('button', {
              type: 'button',
              style: cardCancelStyle,
              onClick: () => { setConfirming(false) },
            }, t('card.cancel')),
            h('button', {
              type: 'button',
              style: cardConfirmButtonStyle,
              onClick: () => {
                setConfirming(false)
                dismiss()
              },
            }, t('card.confirm'))))
        : null)
    }

    return {
      inject: ['slots', 'sessions', 'remote', 'locale'],

      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, dictionaries), 'dsh-notify: dictionaries')
        const t = ctx.locale.bind(NS)
        const prefs = createPreferences()
        const disclosure = createDisclosure()
        const dismissal = createDismissal()
        ctx.effect(() => () => { prefs.dispose() }, 'dsh-notify: preference source')
        // Turning the indicator off and on again clears a hand dismissal.
        ctx.effect(() => prefs.source.subscribe(() => {
          if (prefs.get().master !== true || prefs.get().unread !== true) dismissal.reset()
        }), 'dsh-notify: unread card dismissal')

        /** Last observed running state per Session; absent means "not observed yet". */
        const running = new Map()
        /** Sessions whose current turn reported an error. */
        const errored = new Set()
        /** Last announcement instant per Session, collapsing duplicates and bursts. */
        const announcedAt = new Map()
        /** Pending interaction already announced per Session. */
        const pendingSeen = new Map()
        let audioContext
        let lastSoundAt = 0
        let warned = false

        const warn = (message) => {
          if (warned) return
          warned = true
          try {
            ctx.logger?.warn?.(message)
          } catch {
            // Logging is optional.
          }
        }

        const listSnapshot = () => {
          try {
            return ctx.sessions.list.getSnapshot()
          } catch {
            return undefined
          }
        }

        const rowOf = (sessionId) => listSnapshot()?.byId?.[sessionId]

        const titleOf = (sessionId) => {
          const row = rowOf(sessionId)
          const title = typeof row?.displayTitle === 'string' ? row.displayTitle.trim() : ''
          const base = title === '' ? t('conversation') : title
          // A subagent Session often shares its parent's title; name the origin.
          return row?.origin === 'subagent' ? t('subagent', { title: base }) : base
        }

        /** Whether the central area still shows the Conversation, not another panel. */
        const conversationShown = () => {
          const layout = ctx.get('layout')
          if (layout === undefined) return true
          try {
            return layout.panelInfo.getSnapshot().activePanelId === null
          } catch {
            return true
          }
        }

        const inFront = () => {
          const doc = globalThis.document
          if (doc === undefined) return false
          if (doc.visibilityState !== 'visible') return false
          try {
            return typeof doc.hasFocus !== 'function' || doc.hasFocus()
          } catch {
            return true
          }
        }

        /** The person is already looking at this conversation. */
        const watched = (sessionId) => {
          return inFront() && conversationShown() && (rowOf(sessionId)?.retainedBy?.mainView ?? 0) > 0
        }

        const openSession = (sessionId) => {
          const workspace = ctx.get('uiWorkspace')
          if (workspace === undefined || typeof workspace.openSession !== 'function') return
          try {
            workspace.openSession(sessionId)
          } catch {
            // An archived or hidden Session may refuse navigation.
          }
        }

        const audio = () => {
          try {
            const Ctor = globalThis.window?.AudioContext ?? globalThis.window?.webkitAudioContext ?? globalThis.AudioContext
            if (Ctor === undefined) return undefined
            audioContext ??= new Ctor()
            if (audioContext.state === 'suspended') void audioContext.resume?.()?.catch?.(() => {})
            return audioContext
          } catch {
            return undefined
          }
        }

        /** The generated two-tone chime; no audio file is required. */
        const chime = () => {
          try {
            const context = audio()
            if (context === undefined) return
            const start = context.currentTime + 0.01
            const tone = (frequency, offset, duration, peak) => {
              const oscillator = context.createOscillator()
              const gain = context.createGain()
              oscillator.type = 'sine'
              oscillator.frequency.value = frequency
              gain.gain.setValueAtTime(0.0001, start + offset)
              gain.gain.exponentialRampToValueAtTime(peak, start + offset + 0.02)
              gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + duration)
              oscillator.connect(gain)
              gain.connect(context.destination)
              oscillator.start(start + offset)
              oscillator.stop(start + offset + duration + 0.02)
            }
            tone(880, 0, 0.18, 0.16)
            tone(1174.66, 0.14, 0.24, 0.14)
          } catch {
            // Audio is a nicety; a blocked context must not break the notice.
          }
        }

        /** Play one stored custom sound. */
        const playDataUrl = (dataUrl) => {
          try {
            const Ctor = globalThis.Audio
            if (typeof Ctor !== 'function') return
            const player = new Ctor(dataUrl)
            void player.play?.()?.catch?.(() => {})
          } catch {
            // A refused playback leaves the notification silent but visible.
          }
        }

        const playSound = () => {
          const mode = prefs.get().sound
          if (mode === 'off') return
          const now = Date.now()
          if (now - lastSoundAt < SOUND_GAP_MS) return
          lastSoundAt = now
          if (mode === 'custom') {
            const chosen = storedAudio()
            if (chosen !== undefined) {
              playDataUrl(chosen.dataUrl)
              return
            }
          }
          chime()
        }

        /** Preview respects the chosen sound, including "off" (silent). */
        const previewSound = () => {
          if (prefs.get().sound === 'off') return
          if (prefs.get().sound === 'custom') {
            const chosen = storedAudio()
            if (chosen !== undefined) {
              playDataUrl(chosen.dataUrl)
              return
            }
          }
          chime()
        }

        const bodyOf = (key, sessionId) => {
          if (prefs.get().hideTitle === true) return t(`${key}Hidden`)
          return t(key, { title: titleOf(sessionId) })
        }

        /** Show one OS notification; the sound is the plugin's own. */
        const notify = (sessionId, heading, key) => {
          playSound()
          const Ctor = globalThis.Notification
          if (typeof Ctor !== 'function') return
          try {
            if (Ctor.permission === 'denied') return
            // No `tag`: reusing one makes Windows replace the toast in place,
            // which updates Action Center without showing a new banner.
            const notification = new Ctor(heading, { body: bodyOf(key, sessionId), silent: true })
            notification.onclick = () => {
              try {
                globalThis.window?.focus?.()
              } catch {
                // Focus is best effort; the click already surfaced the app.
              }
              openSession(sessionId)
              try {
                notification.close?.()
              } catch {
                // A closed notification is already gone.
              }
            }
          } catch {
            // A denied or unsupported constructor leaves sound, card, and click.
          }
        }

        const allowedCompletion = (sessionId) => {
          const value = prefs.get()
          if (value.master !== true) return false
          if (value.completion === 'never') return false
          if (value.completion === 'always') return true
          return !watched(sessionId)
        }

        const claim = (sessionId) => {
          const now = Date.now()
          if (now - (announcedAt.get(sessionId) ?? 0) < DEDUPE_MS) return false
          announcedAt.set(sessionId, now)
          return true
        }

        /** A turn stopped running: announce it unless it was never seen running. */
        const finish = (sessionId) => {
          if (rowOf(sessionId)?.blank === true) return
          if (!allowedCompletion(sessionId)) return
          if (!claim(sessionId)) return
          const failed = errored.delete(sessionId)
          notify(sessionId, failed ? t('failed') : t('ready'), failed ? 'failedBody' : 'readyBody')
        }

        const observe = (sessionId, isRunning) => {
          const previous = running.get(sessionId)
          running.set(sessionId, isRunning)
          if (isRunning) {
            errored.delete(sessionId)
            return
          }
          if (previous === true) finish(sessionId)
        }

        /** Callback arrival order is not guaranteed; reconcile against the catalog. */
        const reconcile = () => {
          const snapshot = listSnapshot()
          if (snapshot === undefined) return
          for (const sessionId of snapshot.ids ?? []) {
            const row = snapshot.byId?.[sessionId]
            if (row === undefined) continue
            const isRunning = row.running === true
            if (!running.has(sessionId)) running.set(sessionId, isRunning)
            else if (running.get(sessionId) !== isRunning) observe(sessionId, isRunning)
          }
          if (snapshot.phase === 'ready') {
            const listed = new Set(snapshot.ids ?? [])
            for (const sessionId of [...running.keys()]) {
              if (listed.has(sessionId)) continue
              running.delete(sessionId)
              announcedAt.delete(sessionId)
              errored.delete(sessionId)
              pendingSeen.delete(sessionId)
            }
          }
        }

        /** Which switch owns a pending interaction. */
        const categoryOf = (interaction) => (interaction?.kind === 'approval' ? 'approvals' : 'pending')

        const announcePending = (sessionId, interaction) => {
          const value = prefs.get()
          if (value.master !== true) return
          const category = categoryOf(interaction)
          if (category === 'approvals' ? value.approvals !== true : value.pending !== true) return
          // The card is already on screen when this conversation is the one in view.
          if (watched(sessionId)) return
          if (!claim(sessionId)) return
          if (category === 'approvals') {
            notify(sessionId, t('approval'), 'approvalBody')
            return
          }
          if (interaction?.kind === 'plan-review') {
            notify(sessionId, t('planReview'), 'planReviewBody')
            return
          }
          notify(sessionId, t('question'), 'questionBody')
        }

        /** Follow pending interactions; the first snapshot only seeds the baseline. */
        const watchPending = (uiSession) => {
          const statuses = uiSession?.sessionStatus
          if (statuses === undefined) return undefined
          let seeded = false
          const sync = () => {
            let snapshot
            try {
              snapshot = statuses.getSnapshot()
            } catch {
              return
            }
            if (snapshot === undefined) return
            if (!seeded) {
              seeded = true
              for (const [sessionId, status] of snapshot) {
                const key = status?.pendingInteraction?.key
                if (key !== undefined) pendingSeen.set(sessionId, key)
              }
              return
            }
            for (const [sessionId, status] of snapshot) {
              const interaction = status?.pendingInteraction
              if (interaction === undefined) {
                pendingSeen.delete(sessionId)
                continue
              }
              if (pendingSeen.get(sessionId) === interaction.key) continue
              pendingSeen.set(sessionId, interaction.key)
              announcePending(sessionId, interaction)
            }
            for (const sessionId of [...pendingSeen.keys()]) {
              if (!snapshot.has(sessionId)) pendingSeen.delete(sessionId)
            }
          }
          let unsubscribe
          try {
            unsubscribe = statuses.subscribe(sync)
          } catch {
            unsubscribe = undefined
          }
          sync()
          return () => {
            if (typeof unsubscribe === 'function') unsubscribe()
          }
        }

        // First gesture unlocks WebAudio and lets the shell grant notifications.
        const unlock = () => {
          audio()
          const Ctor = globalThis.Notification
          if (typeof Ctor !== 'function' || Ctor.permission !== 'default') return
          try {
            void Ctor.requestPermission?.()?.catch?.(() => {})
          } catch {
            // Older shells return undefined instead of a promise.
          }
        }

        const listen = (name, handler) => {
          try {
            const off = ctx.remote.$on(name, handler)
            return typeof off === 'function' ? off : () => {}
          } catch {
            warn(`dsh-notify: the Host does not forward ${name}; event watching is off`)
            return () => {}
          }
        }

        ctx.effect(() => {
          const disposers = []
          disposers.push(listen('api-session/status', (sessionId, isRunning) => {
            observe(sessionId, isRunning === true)
          }))
          disposers.push(listen('api-session/error', (sessionId) => {
            errored.add(sessionId)
          }))
          try {
            const off = ctx.sessions.list.subscribe(reconcile)
            if (typeof off === 'function') disposers.push(off)
          } catch {
            warn('dsh-notify: the Session catalog is not observable; completion notices are approximate')
          }
          reconcile()
          const onPointer = () => { unlock() }
          const onKey = () => { unlock() }
          const win = globalThis.window
          try {
            win?.addEventListener?.('pointerdown', onPointer, { passive: true })
            win?.addEventListener?.('keydown', onKey)
          } catch {
            // A shell without window events keeps sound locked until playback lands.
          }
          return () => {
            for (const off of disposers) {
              try {
                off()
              } catch {
                // A transport that already dropped its listener is clean.
              }
            }
            try {
              win?.removeEventListener?.('pointerdown', onPointer)
              win?.removeEventListener?.('keydown', onKey)
            } catch {
              // Nothing to detach.
            }
            try {
              void audioContext?.close?.()
            } catch {
              // A closed context is already silent.
            }
            audioContext = undefined
            running.clear()
            errored.clear()
            announcedAt.clear()
            pendingSeen.clear()
          }
        }, 'dsh-notify: session signals')

        // Pending interactions are optional: a Host without ui-session still
        // gets completion notices, sound, and the unread pill.
        ctx.inject(['uiSession'], (child) => {
          child.effect(() => watchPending(child.uiSession), 'dsh-notify: pending interactions')
        })

        const preferenceFace = () => ({
          hooks: { prefs: prefs.source, disclosure: disclosure.source },
          setPref: (field, value) => { void prefs.set(field, value) },
          toggleDisclosure: () => { disclosure.toggle() },
          acceptAudio,
          previewSound,
        })

        // Settings rows exist only with the settings transport: without it the
        // rows could neither show nor store a Host-backed value.
        ctx.inject(['configForms'], (child) => {
          let form
          try {
            form = child.configForms.get(HOST_NS)
          } catch {
            form = undefined
          }
          if (form === undefined) {
            warn(`dsh-notify: no settings form for "${HOST_NS}"; preferences stay in this browser`)
            return
          }
          prefs.attach(form)
          child.effect(() => () => { prefs.detach() }, 'dsh-notify: preference binding')
          void migrateLegacy(form).catch(() => {
            // Migration is a convenience; a refused write leaves the old key in place.
          })
          const rows = [
            { id: 'master', order: 60, Component: MasterRow },
            { id: 'completion', order: 61, Component: CompletionRow },
            { id: 'approvals', order: 62, Component: ApprovalsRow },
            { id: 'pending', order: 63, Component: PendingRow },
            { id: 'sound', order: 64, Component: SoundRow },
            { id: 'hideTitle', order: 65, Component: HideTitleRow },
            { id: 'unreadIndicator', order: 66, Component: UnreadRow },
          ]
          for (const row of rows) {
            child.slots.inject('settings.general.item', () => child.slots.register({
              name: 'settings.general.item',
              id: `local.dshNotify.${row.id}`,
              order: row.order,
              locale: NS,
              inject: preferenceFace,
            }, row.Component))
          }
        })

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'local.dshNotify.unread',
          order: 20,
          locale: NS,
          inject: () => ({
            openSession,
            dismiss: () => { dismissal.dismiss() },
            setPref: (field, value) => { void prefs.set(field, value) },
            hooks: { prefs: prefs.source, card: dismissal.source },
          }),
        }, UnreadCard))
      },
    }

    /**
     * Carry the previous plugin's browser preferences into the Host document
     * once, then drop the old key. Only an empty user layer is migrated, and
     * only fields whose mapped value differs from the schema default.
     */
    async function migrateLegacy(form) {
      const legacy = readJson(LEGACY_KEY)
      if (legacy === undefined) return
      const ready = await whenReady(form)
      if (!ready) return
      const user = form.getSnapshot()?.user
      const empty = user === undefined || user === null
        || (typeof user === 'object' && Object.keys(user).length === 0)
      if (empty) {
        const mapped = {}
        if (legacy.quietWhenFocused === true) mapped.completion = 'unfocused'
        else if (legacy.quietWhenFocused === false) mapped.completion = 'always'
        if (legacy.sound === false) mapped.sound = 'off'
        for (const [field, value] of Object.entries(mapped)) {
          if (value === DEFAULT_PREFS[field]) continue
          try {
            await form.set(field, value)
          } catch {
            return
          }
        }
      }
      removeKey(LEGACY_KEY)
    }

    /** Wait for the first authoritative settings snapshot. */
    function whenReady(form) {
      return new Promise((resolve) => {
        const status = () => form.getSnapshot()?.status
        if (status() !== 'loading') {
          resolve(true)
          return
        }
        let unsubscribe
        let timer
        const finish = (value) => {
          if (typeof unsubscribe === 'function') unsubscribe()
          if (timer !== undefined) clearTimeout(timer)
          resolve(value)
        }
        try {
          unsubscribe = form.subscribe(() => {
            if (status() !== 'loading') finish(true)
          })
        } catch {
          finish(false)
          return
        }
        timer = setTimeout(() => finish(false), 5000)
      })
    }
  },
})
