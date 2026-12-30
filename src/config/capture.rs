use laravel::config::Section;

#[derive(Debug, Clone, Section)]
pub struct Capture {
    /// The filesystem disk that holds capture photos. It must not be publicly served.
    #[env("CAPTURE_DISK", default = "local")]
    pub disk: String,
}
