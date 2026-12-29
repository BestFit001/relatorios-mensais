// Usuário master: o único que cadastra, edita e remove acessos. Fixo no código (e-mail do Felipe), com EMAIL_MASTER na Vercel para trocar sem mexer no código.
export const EMAIL_MASTER_PADRAO = "felipe.camargo@usebestfit.com.br";
export const emailMaster = (): string => String(process.env.EMAIL_MASTER || EMAIL_MASTER_PADRAO).trim().toLowerCase();
export const ehMaster = (email: any): boolean => !!email && String(email).trim().toLowerCase() === emailMaster();
