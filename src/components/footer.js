function escapeText(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export function footer(address, accounts) {
  return `<footer id="footer" class="dark">
  <div class="container">
    <div class="footer-widgets-wrap">
      <div class="row col-mb-50">
        <div class="col-lg-8">
          <div class="row col-mb-50">
            <div class="col-md-8">
              <div class="widget">
                <img src="images/footer-widget-logo.png" alt="HCI+D Lab" class="footer-logo">
                <div>
                  <address>${address.map(escapeText).join("<br>")}</address>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="col-lg-4">
          <div class="row col-mb-50">
            <div class="col-md-4 col-lg-12">
              <div class="widget">
              </div>
            </div>
            <div class="col-md-3 col-lg-12">
              <div class="widget">
                <br>
                <a href="https://www.snu.ac.kr"><img src="images/snu-logo.png" alt="Seoul National University" class="snu-footer-logo"></a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
  <div id="copyrights">
    <div class="container">
      <div class="row col-mb-30">
        <div class="col-md-6 text-center text-md-start">
          ${accounts?'<a href="/account">My Account</a> &nbsp; · &nbsp; <a href="/account/register">Sign Up</a><br>':''}
          Copyrights &copy; 2025 All Rights Reserved by hci+d lab., Seoul National University.<br>
        </div>
      </div>
    </div>
  </div>
</footer>`
}
