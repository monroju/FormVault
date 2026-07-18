import { render } from 'preact'
import { PdfWorkspace } from './PdfWorkspace'
import '../popup/styles.css'

render(<PdfWorkspace />, document.getElementById('app')!)
