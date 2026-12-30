use laravel::config::Section;
use laravel::config::app::Environment;

#[derive(Debug, Clone, Section)]
pub struct LocalOwner {
    /// The account to sign in automatically. It applies only when `APP_ENV` is `local` or `testing`.
    #[env("AUTO_LOGIN_EMAIL")]
    pub email: Option<String>,
}

impl LocalOwner {
    pub fn is_enabled(&self) -> bool {
        let is_private_machine = matches!(laravel::config().app.env, Environment::Local | Environment::Testing);

        is_private_machine && self.email.as_deref().is_some_and(|email| !email.is_empty())
    }
}
