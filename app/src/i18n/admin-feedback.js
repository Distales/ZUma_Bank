const ru = {
  lookupUser: 'Поиск пользователя и счетов', lookupLabel: 'Логин или ID пользователя', find: 'Найти',
  accountList: 'Счета пользователя', noAccounts: 'У пользователя ещё нет счетов.', useUser: 'Выбрать пользователя',
  useAccount: 'Выбрать счёт', primary: 'Основной', closed: 'Закрыт', active: 'Активен', blocked: 'Заблокирован',
  chooseForAction: 'Найти счета', deleteUser: 'Удалить пользователя', deleteAccount: 'Удалить счёт',
  open_account: 'Открыть счёт', set_account_balance: 'Изменить остаток', newBalance: 'Новый остаток',
  confirmDeleteUser: 'Подтверждаю удаление доступа пользователя и закрытие его счетов. История операций сохранится.',
  confirmDeleteAccount: 'Подтверждаю закрытие счёта. История операций и сохранённый остаток останутся в журнале.',
  legacyRoleRequest: 'Теперь изменить роль может только Суперадмин через служебные инструменты.',
  regularJournal: 'Журнал заявок', developerJournal: 'Журнал разработчиков', outcome: 'Результат',
  created: 'Создано', approved: 'Одобрено', executed: 'Выполнено', rejected: 'Отклонено', expired: 'Истекло',
  operation: 'ID операции', request: 'ID заявки', targetType: 'Тип цели', account: 'Счёт', user: 'Пользователь',
  noTarget: '—', bootstrap_superadmin: 'Создание Суперадмина', create_admin: 'Создание администратора',
  list_users: 'Просмотр каталога пользователей', lookup_user: 'Поиск пользователя и счетов',
};

const labels = {
  ru,
  kk: {
    lookupUser: 'Пайдаланушы мен шоттарды іздеу', lookupLabel: 'Пайдаланушы логині немесе ID', find: 'Табу',
    accountList: 'Пайдаланушының шоттары', noAccounts: 'Пайдаланушыда әзірге шот жоқ.', useUser: 'Пайдаланушыны таңдау',
    useAccount: 'Шотты таңдау', primary: 'Негізгі', closed: 'Жабық', active: 'Белсенді', blocked: 'Бұғатталған',
    chooseForAction: 'Шоттарды табу', deleteUser: 'Пайдаланушыны жою', deleteAccount: 'Шотты жою',
    open_account: 'Шот ашу', set_account_balance: 'Қалдықты өзгерту', newBalance: 'Жаңа қалдық',
    confirmDeleteUser: 'Пайдаланушының қолжетімділігін жоюды және шоттарын жабуды растаймын. Операциялар тарихы сақталады.',
    confirmDeleteAccount: 'Шотты жабуды растаймын. Операциялар тарихы мен қалдық журналда сақталады.',
    legacyRoleRequest: 'Рөлді енді тек Суперадмин қызметтік құралдар арқылы өзгерте алады.',
    regularJournal: 'Өтінімдер журналы', developerJournal: 'Әзірлеушілер журналы', outcome: 'Нәтиже',
    created: 'Жасалды', approved: 'Мақұлданды', executed: 'Орындалды', rejected: 'Қабылданбады', expired: 'Мерзімі өтті',
    operation: 'Операция ID', request: 'Өтінім ID', targetType: 'Нысан түрі', account: 'Шот', user: 'Пайдаланушы',
    noTarget: '—', bootstrap_superadmin: 'Суперадмин құру', create_admin: 'Әкімші құру',
    list_users: 'Пайдаланушылар тізімін қарау', lookup_user: 'Пайдаланушы мен шоттарды іздеу',
  },
  en: {
    lookupUser: 'Find a user and their accounts', lookupLabel: 'Username or user ID', find: 'Find',
    accountList: 'User accounts', noAccounts: 'This user has no accounts yet.', useUser: 'Select user',
    useAccount: 'Select account', primary: 'Primary', closed: 'Closed', active: 'Active', blocked: 'Blocked',
    chooseForAction: 'Find accounts', deleteUser: 'Delete user', deleteAccount: 'Delete account',
    open_account: 'Open account', set_account_balance: 'Change balance', newBalance: 'New balance',
    confirmDeleteUser: 'I confirm removal of this user’s access and closure of their accounts. Operation history is retained.',
    confirmDeleteAccount: 'I confirm closing this account. Operation history and its recorded balance are retained.',
    legacyRoleRequest: 'Only the Superadmin can now change roles through technical tools.',
    regularJournal: 'Request journal', developerJournal: 'Developer journal', outcome: 'Outcome',
    created: 'Created', approved: 'Approved', executed: 'Executed', rejected: 'Rejected', expired: 'Expired',
    operation: 'Operation ID', request: 'Request ID', targetType: 'Target type', account: 'Account', user: 'User',
    noTarget: '—', bootstrap_superadmin: 'Superadmin created', create_admin: 'Administrator created',
    list_users: 'User directory viewed', lookup_user: 'User and accounts looked up',
  },
};

export function adminFeedbackLabel(locale, key, fallback = key) {
  return labels[locale]?.[key] ?? ru[key] ?? fallback;
}
